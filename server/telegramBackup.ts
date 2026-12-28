import zlib from 'node:zlib';
import { dataStore } from './dataStore';
import { repairReplica } from './repairStore';
import { customerBotToken, weeklySchedule } from './customerTelegram';
import { lastSunday } from './customerTelegramLogic';
import { ownerWeeklyPdf } from './weeklyStatements';
import { tashkentDate } from './expenseLogic';

/** Har kuni shu vaqtdan keyin (Toshkent) bir marta yuboriladi. */
const BACKUP_TIME = '21:00';
/** Telegram bot orqali yuboriladigan fayl chegarasi 50 MB. */
const MAX_BYTES = 49 * 1024 * 1024;

const tashkentTime = (date = new Date()) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);

/**
 * Zaxira fayli: POS bazasi va ta'mir buyurtmalari. Maxfiy kalitlar (API kalit, bot tokenlari) kirmaydi;
 * PIN-kodlar (auth.json) ham kirmaydi — tiklashda server o'zidagisini saqlaydi.
 */
export function buildBackup(now = new Date()): { fileName: string; data: Buffer; summary: string } {
  const pos = structuredClone(dataStore.getState()) as unknown as Record<string, any>;
  delete pos.apiKey;
  if (pos.telegramConfig) pos.telegramConfig = { ...pos.telegramConfig, botToken: '' };
  const bundle = { format: 'mobileparts-backup-v1', createdAt: now.toISOString(), pos, repairs: repairReplica.read() };
  const data = zlib.gzipSync(Buffer.from(JSON.stringify(bundle)), { level: 9 });
  const day = tashkentDate(now);
  const active = (pos.debts || []).filter((d: any) => d.status !== 'yopildi' && !d.cancelledAt && d.kind !== 'avans');
  const summary = [
    `💾 MOBILE PARTS — kunlik zaxira (${day.split('-').reverse().join('.')} ${tashkentTime(now)})`,
    `Tovarlar: ${(pos.products || []).length} ta, harakatlar: ${(pos.movements || []).length} ta`,
    `Faol nasiyalar: ${active.length} ta, jami ${Math.round(active.reduce((s: number, d: any) => s + (d.remainingAmount || 0), 0)).toLocaleString('ru-RU')}`,
    `Fayl: ${(data.length / 1024).toFixed(0)} KB. Bu faylni hech kimga yubormang — unda mijozlar ma'lumoti bor.`
  ].join('\n');
  return { fileName: `mobileparts-zaxira-${day}.json.gz`, data, summary };
}

async function sendDocument(token: string, chatId: string, fileName: string, data: Buffer, caption: string, type = 'application/gzip') {
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption.slice(0, 1000));
  form.append('document', new Blob([new Uint8Array(data)], { type }), fileName);
  const response = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, { method: 'POST', body: form });
  const body = await response.json().catch(() => ({})) as { ok?: boolean; description?: string };
  if (!response.ok || !body.ok) {
    const reason = body.description || `HTTP ${response.status}`;
    throw new Error(/chat not found/i.test(reason)
      ? "Chat topilmadi: avval botga Telegramda /start yozing va Chat ID to'g'riligini tekshiring."
      : `Telegram rad etdi: ${reason}`);
  }
}

let running = false;

/** Zaxirani hozir yuboradi. Natija sozlamada saqlanadi (oxirgi yuborilgan vaqt yoki xato). */
export async function sendBackupNow(now = new Date()): Promise<{ success: boolean; error?: string; size?: number }> {
  if (running) return { success: false, error: 'Zaxira hozir yuborilmoqda, biroz kuting.' };
  const config = dataStore.getTelegramConfig();
  const token = (config.botToken || customerBotToken() || '').trim();
  const chatId = (config.backupChatId || '').trim();
  if (!token) return { success: false, error: "Telegram bot tokeni kiritilmagan (Telegram sozlamalari)." };
  if (!chatId) return { success: false, error: 'Zaxira uchun Chat ID kiritilmagan.' };
  running = true;
  try {
    const backup = buildBackup(now);
    if (backup.data.length > MAX_BYTES) throw new Error('Zaxira fayli 49 MB dan katta — Telegram qabul qilmaydi.');
    await sendDocument(token, chatId, backup.fileName, backup.data, backup.summary);
    dataStore.setTelegramConfig({ lastBackupDay: tashkentDate(now), lastBackupAt: now.toISOString(), lastBackupError: '' });
    return { success: true, size: backup.data.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dataStore.setTelegramConfig({ lastBackupError: `${now.toISOString()}: ${message}` });
    console.error('[Zaxira] Telegramga yuborilmadi:', message);
    return { success: false, error: message };
  } finally {
    running = false;
  }
}

/** Bugungi zaxira vaqti keldimi va hali yuborilmaganmi. */
export function backupDue(config: { backupEnabled?: boolean; backupChatId?: string; lastBackupDay?: string; lastBackupError?: string }, now = new Date()): boolean {
  if (!config.backupEnabled || !config.backupChatId) return false;
  if (tashkentTime(now) < BACKUP_TIME || config.lastBackupDay === tashkentDate(now)) return false;
  // Xato bo'lsa har 10 daqiqada emas, soatiga bir marta qayta urinadi.
  const failedAt = config.lastBackupError ? Date.parse(config.lastBackupError.slice(0, 24)) : NaN;
  return !(Number.isFinite(failedAt) && now.getTime() - failedAt < 60 * 60 * 1000);
}

let weeklyRunning = false;

/**
 * Rahbarga haftalik nasiya hisoboti (bitta PDF: umumiy jadval + har bir mijoz hisobi).
 * Zaxira bilan bir xil shaxsiy chatga yuboriladi. `cutoff` berilmasa — oxirgi yakshanba kesimi.
 */
export async function sendOwnerWeeklyNow(now = new Date(), cutoff?: number): Promise<{ success: boolean; error?: string; customers?: number }> {
  if (weeklyRunning) return { success: false, error: 'Haftalik hisobot hozir yuborilmoqda, biroz kuting.' };
  const config = dataStore.getTelegramConfig();
  const token = (config.botToken || customerBotToken() || '').trim();
  const chatId = (config.backupChatId || '').trim();
  if (!token) return { success: false, error: "Telegram bot tokeni kiritilmagan (Telegram sozlamalari)." };
  if (!chatId) return { success: false, error: 'Shaxsiy Chat ID kiritilmagan (Kunlik zaxira bo‘limi).' };
  const { hour, minute } = weeklySchedule();
  const kesim = cutoff ?? lastSunday(now.getTime(), hour, minute);
  weeklyRunning = true;
  try {
    const db = dataStore.getState();
    // Qo'lda yuborilganda davr bugungacha (oxirgi 7 kun) bo'ladi.
    const report = ownerWeeklyPdf(db.debts, db.movements, db.storeInfo, cutoff ?? now.getTime());
    await sendDocument(token, chatId, report.fileName, report.data, report.caption, 'application/pdf');
    if (cutoff !== undefined || kesim > (config.lastOwnerWeeklyCutoff ?? 0)) {
      dataStore.setTelegramConfig({ lastOwnerWeeklyCutoff: Math.max(kesim, config.lastOwnerWeeklyCutoff ?? 0), lastOwnerWeeklyError: '' });
    }
    return { success: true, customers: report.customers };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dataStore.setTelegramConfig({ lastOwnerWeeklyError: `${now.toISOString()}: ${message}` });
    console.error('[Haftalik hisobot] Telegramga yuborilmadi:', message);
    return { success: false, error: message };
  } finally {
    weeklyRunning = false;
  }
}

/** Yakshanba kesimi keldi va bu hafta hali yuborilmagan bo'lsa — kesim vaqti, aks holda null. */
export function ownerWeeklyDue(
  config: { backupChatId?: string; lastOwnerWeeklyCutoff?: number; lastOwnerWeeklyError?: string },
  schedule: { hour: number; minute: number }, now = new Date()
): number | null {
  if (!config.backupChatId) return null;
  const cutoff = lastSunday(now.getTime(), schedule.hour, schedule.minute);
  if (cutoff <= (config.lastOwnerWeeklyCutoff ?? 0)) return null;
  // Kesimdan 6 soatdan ko'p o'tgan bo'lsa (server o'chiq edi) — eskirgan hisobot yuborilmaydi.
  if (now.getTime() - cutoff > 6 * 3600 * 1000) return null;
  const failedAt = config.lastOwnerWeeklyError ? Date.parse(config.lastOwnerWeeklyError.slice(0, 24)) : NaN;
  return Number.isFinite(failedAt) && failedAt >= cutoff && now.getTime() - failedAt < 30 * 60 * 1000 ? null : cutoff;
}

export function startBackupScheduler() {
  if (process.env.POS_LOCAL_DEVICE === '1') return;
  // Birinchi ishga tushishda o'tgan yakshanba hisoboti qayta yuborilmasin.
  const config = dataStore.getTelegramConfig();
  if (config.lastOwnerWeeklyCutoff === undefined) {
    const { hour, minute } = weeklySchedule();
    dataStore.setTelegramConfig({ lastOwnerWeeklyCutoff: lastSunday(Date.now(), hour, minute) });
  }
  const tick = () => {
    try {
      const current = dataStore.getTelegramConfig();
      if (backupDue(current)) void sendBackupNow();
      const due = ownerWeeklyDue(current, weeklySchedule());
      if (due !== null) void sendOwnerWeeklyNow(new Date(), due);
    } catch (error) {
      console.error('[Zaxira] Jadval xatosi:', error);
    }
  };
  // Har daqiqada: haftalik hisobot aynan 14:50 da (kechikish 1 daqiqagacha) ketadi.
  setInterval(tick, 60 * 1000).unref?.();
}

