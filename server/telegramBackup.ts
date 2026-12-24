import zlib from 'node:zlib';
import { dataStore } from './dataStore';
import { repairReplica } from './repairStore';
import { customerBotToken } from './customerTelegram';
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

async function sendDocument(token: string, chatId: string, fileName: string, data: Buffer, caption: string) {
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption);
  form.append('document', new Blob([data], { type: 'application/gzip' }), fileName);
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

export function startBackupScheduler() {
  if (process.env.POS_LOCAL_DEVICE === '1') return;
  const tick = () => {
    try {
      if (backupDue(dataStore.getTelegramConfig())) void sendBackupNow();
    } catch (error) {
      console.error('[Zaxira] Jadval xatosi:', error);
    }
  };
  setInterval(tick, 10 * 60 * 1000).unref?.();
}

