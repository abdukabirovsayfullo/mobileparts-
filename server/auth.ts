import { weakPin } from '../src/utils/pinRules';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';

export type UserRole = 'owner' | 'worker' | 'technician';

export interface AuthUser {
  id: string;
  name: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

interface StoredUser extends AuthUser {
  pinHash: string;
}

interface AuthDatabase {
  users: StoredUser[];
  updatedAt: string;
}

interface SessionRecord {
  token: string;
  userId: string;
  createdAt: number;
  lastActivityAt: number;
}

const AUTH_FILE = path.join(process.cwd(), 'data', 'auth.json');
const SESSION_COOKIE = 'mp_session';
const OWNER_IDLE_MS = 8 * 60 * 60 * 1000;
const WORKER_IDLE_MS = 12 * 60 * 60 * 1000;
const sessions = new Map<string, SessionRecord>();
const failedLogins = new Map<string, { count: number; lockedUntil: number; strikes?: number }>();

/**
 * Xato PIN: har 5 xatodan keyin qulf, har safar ikki baravar uzoqroq (1, 2, 4 ... 60 daqiqagacha).
 * 4 xonali PINni ketma-ket terib topishni amalda imkonsiz qiladi. Qulf bo'lsa soniyalarini qaytaradi.
 */
function registerFailure(key: string): number {
  const attempt = failedLogins.get(key) || { count: 0, lockedUntil: 0, strikes: 0 };
  const count = attempt.count + 1;
  if (count < 5) {
    failedLogins.set(key, { ...attempt, count, lockedUntil: 0 });
    return 0;
  }
  const strikes = (attempt.strikes || 0) + 1;
  const seconds = Math.min(3600, 60 * 2 ** (strikes - 1));
  failedLogins.set(key, { count: 0, lockedUntil: Date.now() + seconds * 1000, strikes });
  return seconds;
}
const waitText = (seconds: number) => seconds >= 120 ? `${Math.ceil(seconds / 60)} daqiqa` : `${seconds} soniya`;

/** Yangi PIN qoidalari: 4–8 raqam, oson bo'lmasin; Rahbar PINi kamida 6 raqam. Xato matnini qaytaradi. */
export function pinProblem(pin: string, role: UserRole): string | undefined {
  if (!/^\d{4,8}$/.test(pin)) return "PIN 4–8 xonali raqam bo'lishi kerak.";
  if (role === 'owner' && pin.length < 6) return "Rahbar PINi kamida 6 xonali bo'lishi kerak.";
  if (weakPin(pin)) return "Bu PIN juda oson (masalan 1111, 1234, 1212). Boshqa PIN tanlang.";
  return undefined;
}

const publicUser = ({ pinHash: _pinHash, ...user }: StoredUser): AuthUser => user;

function hashPin(pin: string, salt = crypto.randomBytes(16).toString('hex')): string {
  const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPin(pin: string, stored: string): boolean {
  const [algorithm, salt, expectedHex] = stored.split('$');
  if (algorithm !== 'scrypt' || !salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = crypto.scryptSync(pin, salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function saveAuthDatabase(database: AuthDatabase): void {
  fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
  const tempFile = `${AUTH_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(database, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempFile, AUTH_FILE);
}

function loadAuthDatabase(): AuthDatabase {
  try {
    if (fs.existsSync(AUTH_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')) as AuthDatabase;
      if (Array.isArray(parsed.users) && parsed.users.length > 0) return parsed;
    }
  } catch (error) {
    console.error('[Auth] auth.json o\'qilmadi:', error);
  }

  const initialPin = process.env.POS_OWNER_PIN || '';
  if (!/^\d{4,8}$/.test(initialPin)) {
    throw new Error('POS_OWNER_PIN o‘zgaruvchisini sozlang (4–8 raqam). Standart PIN bilan ishga tushirish taqiqlangan.');
  }
  const now = new Date().toISOString();
  const database: AuthDatabase = {
    users: [{
      id: 'owner',
      name: process.env.POS_OWNER_NAME || 'Rahbar',
      role: 'owner',
      active: true,
      createdAt: now,
      pinHash: hashPin(initialPin)
    }],
    updatedAt: now
  };
  saveAuthDatabase(database);
  return database;
}

let authDatabase = loadAuthDatabase();

export const authReplica = {
  read: () => authDatabase,
  write(next: AuthDatabase) {
    saveAuthDatabase(next);
    authDatabase = next;
    sessions.clear();
  }
};

function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie || '';
  return raw.split(';').reduce<Record<string, string>>((result, part) => {
    const separator = part.indexOf('=');
    if (separator > 0) result[part.slice(0, separator).trim()] = decodeURIComponent(part.slice(separator + 1).trim());
    return result;
  }, {});
}

function setSessionCookie(res: Response, token: string): void {
  const secure = process.env.NODE_ENV === 'production' && process.env.POS_LOCAL_DEVICE !== '1' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict${secure}`);
}

function clearSessionCookie(res: Response): void {
  const secure = process.env.NODE_ENV === 'production' && process.env.POS_LOCAL_DEVICE !== '1' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}

/** Ishchi uchun Rahbar tasdig'i (masalan 7 kundan eski qaytarish). Muvaffaqiyatda Rahbar ismini qaytaradi. */
export function verifyOwnerApproval(req: Request, pin: unknown): { ok: true; ownerName: string } | { ok: false; status: number; error: string } {
  const attemptKey = `${clientIp(req)}:owner-approval`;
  const attempt = failedLogins.get(attemptKey) || { count: 0, lockedUntil: 0 };
  if (attempt.lockedUntil > Date.now()) {
    return { ok: false, status: 429, error: `${Math.ceil((attempt.lockedUntil - Date.now()) / 1000)} soniyadan keyin qayta urinib ko'ring.` };
  }
  const value = String(pin || '').trim();
  const owner = /^\d{4,8}$/.test(value)
    ? authDatabase.users.find(user => user.role === 'owner' && user.active && verifyPin(value, user.pinHash))
    : undefined;
  if (!owner) {
    const locked = registerFailure(attemptKey);
    return { ok: false, status: locked ? 429 : 403, error: locked ? `5 marta xato Rahbar PIN'i. ${waitText(locked)} kuting.` : "Rahbar PIN'i noto'g'ri." };
  }
  failedLogins.delete(attemptKey);
  return { ok: true, ownerName: owner.name };
}

export function getRequestUser(req: Request): AuthUser | undefined {
  return (req as Request & { authUser?: AuthUser }).authUser;
}

function resolveSession(req: Request): { session: SessionRecord; user: StoredUser } | undefined {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return undefined;
  const session = sessions.get(token);
  if (!session) return undefined;
  const user = authDatabase.users.find(candidate => candidate.id === session.userId && candidate.active);
  if (!user) {
    sessions.delete(token);
    return undefined;
  }
  const idleLimit = user.role === 'owner' ? OWNER_IDLE_MS : WORKER_IDLE_MS;
  if (Date.now() - session.lastActivityAt > idleLimit) {
    sessions.delete(token);
    return undefined;
  }
  return { session, user };
}

export function attachSessionUser(req: Request): AuthUser | undefined {
  const resolved = resolveSession(req);
  if (!resolved) return undefined;
  const user = publicUser(resolved.user);
  (req as Request & { authUser?: AuthUser }).authUser = user;
  return user;
}

export function requireSession(req: Request, res: Response, next: NextFunction) {
  const user = attachSessionUser(req);
  if (!user) {
    clearSessionCookie(res);
    return res.status(401).json({ success: false, error: 'Sessiya tugagan. PIN bilan qayta kiring.' });
  }
  next();
}

export function requireOwner(req: Request, res: Response, next: NextFunction) {
  requireSession(req, res, () => {
    if (getRequestUser(req)?.role !== 'owner') {
      return res.status(403).json({ success: false, error: 'Bu amal faqat rahbar uchun ruxsat etilgan.' });
    }
    next();
  });
}

export const authRouter = express.Router();

authRouter.get('/users', (_req, res) => {
  res.json({
    success: true,
    users: authDatabase.users.filter(user => user.active).map(publicUser)
  });
});

authRouter.post('/login', (req, res) => {
  const userId = String(req.body?.userId || '').trim();
  const pin = String(req.body?.pin || '').trim();
  const user = authDatabase.users.find(candidate => candidate.id === userId && candidate.active);
  const attemptKey = `${clientIp(req)}:${userId}`;
  const attempt = failedLogins.get(attemptKey) || { count: 0, lockedUntil: 0 };

  if (attempt.lockedUntil > Date.now()) {
    const retryAfter = Math.ceil((attempt.lockedUntil - Date.now()) / 1000);
    res.setHeader('Retry-After', String(retryAfter));
    return res.status(429).json({ success: false, error: `${retryAfter} soniyadan keyin qayta urinib ko'ring.`, retryAfter });
  }

  if (!user || !/^\d{4,8}$/.test(pin) || !verifyPin(pin, user.pinHash)) {
    const locked = registerFailure(attemptKey);
    const left = 5 - (failedLogins.get(attemptKey)?.count || 0);
    return res.status(locked ? 429 : 401).json({
      success: false,
      error: locked ? `5 marta xato PIN kiritildi. ${waitText(locked)} kuting.` : `PIN noto'g'ri. ${left} ta urinish qoldi.`,
      retryAfter: locked || undefined
    });
  }

  failedLogins.delete(attemptKey);
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, { token, userId: user.id, createdAt: Date.now(), lastActivityAt: Date.now() });
  setSessionCookie(res, token);
  return res.json({ success: true, user: publicUser(user) });
});

authRouter.get('/me', requireSession, (req, res) => {
  res.json({ success: true, user: getRequestUser(req) });
});

authRouter.post('/touch', requireSession, (req, res) => {
  const token = parseCookies(req)[SESSION_COOKIE];
  const session = token ? sessions.get(token) : undefined;
  if (session) session.lastActivityAt = Date.now();
  res.json({ success: true });
});

authRouter.post('/logout', (req, res) => {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) sessions.delete(token);
  clearSessionCookie(res);
  res.json({ success: true });
});

authRouter.get('/manage/users', requireOwner, (_req, res) => {
  res.json({ success: true, users: authDatabase.users.map(publicUser) });
});

authRouter.post('/manage/users', requireOwner, (req, res) => {
  const name = String(req.body?.name || '').trim();
  const pin = String(req.body?.pin || '').trim();
  const role: UserRole = req.body?.role === 'technician' ? 'technician' : 'worker';
  if (name.length < 2) return res.status(400).json({ success: false, error: 'Ism kiriting.' });
  const problem = pinProblem(pin, role);
  if (problem) return res.status(400).json({ success: false, error: problem });
  const now = new Date().toISOString();
  const user: StoredUser = {
    id: `${role}-${crypto.randomUUID()}`,
    name,
    role,
    active: true,
    createdAt: now,
    pinHash: hashPin(pin)
  };
  authDatabase.users.push(user);
  authDatabase.updatedAt = now;
  saveAuthDatabase(authDatabase);
  res.status(201).json({ success: true, user: publicUser(user) });
});

authRouter.patch('/manage/users/:id', requireOwner, (req, res) => {
  const user = authDatabase.users.find(candidate => candidate.id === req.params.id);
  if (!user) return res.status(404).json({ success: false, error: 'Xodim topilmadi.' });
  if (user.role === 'owner' && req.body?.active === false) {
    return res.status(400).json({ success: false, error: "Asosiy rahbar hisobini o'chirib bo'lmaydi." });
  }
  if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) user.name = req.body.name.trim();
  if (typeof req.body?.active === 'boolean') user.active = req.body.active;
  if (typeof req.body?.pin === 'string') {
    const pin = req.body.pin.trim();
    const problem = pinProblem(pin, user.role);
    if (problem) return res.status(400).json({ success: false, error: problem });
    // Rahbar PINini almashtirish uchun joriy PIN shart: ochiq qolgan sessiyadan begona odam almashtira olmasin.
    if (user.role === 'owner') {
      const key = `${clientIp(req)}:owner-pin-change`;
      if ((failedLogins.get(key)?.lockedUntil || 0) > Date.now()) return res.status(429).json({ success: false, error: 'Biroz kuting va qayta urinib ko‘ring.' });
      if (!verifyPin(String(req.body?.currentPin || '').trim(), user.pinHash)) {
        const locked = registerFailure(key);
        return res.status(locked ? 429 : 403).json({ success: false, error: locked ? `Ko'p xato. ${waitText(locked)} kuting.` : "Joriy PIN noto'g'ri." });
      }
      failedLogins.delete(key);
    }
    if (verifyPin(pin, user.pinHash)) return res.status(400).json({ success: false, error: 'Yangi PIN eskisi bilan bir xil.' });
    user.pinHash = hashPin(pin);
    // Bu foydalanuvchining boshqa qurilmalardagi sessiyalari yopiladi (shu qurilma ochiq qoladi).
    const current = parseCookies(req)[SESSION_COOKIE];
    for (const [token, session] of sessions) if (session.userId === user.id && token !== current) sessions.delete(token);
  }
  authDatabase.updatedAt = new Date().toISOString();
  saveAuthDatabase(authDatabase);
  res.json({ success: true, user: publicUser(user) });
});
