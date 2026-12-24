import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

test("zaxira: kalitlarsiz fayl, vaqt jadvali va Telegramga yuborish", async (ctx) => {
  const cwd = process.cwd();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-backup-'));
  process.chdir(temp);
  const realFetch = globalThis.fetch;
  ctx.after(async () => { globalThis.fetch = realFetch; await new Promise(r => setTimeout(r, 500)); process.chdir(cwd); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  process.env.POS_OWNER_PIN = '6719';
  const { dataStore } = await import('./dataStore');
  const { buildBackup, backupDue, sendBackupNow } = await import('./telegramBackup');
  dataStore.setTelegramConfig({ botToken: '123:SECRET-TOKEN', chatId: '-100555' });

  const backup = buildBackup(new Date('2026-12-24T18:35:00Z'));
  assert.equal(backup.fileName, 'mobileparts-zaxira-2026-12-24.json.gz');
  const text = zlib.gunzipSync(backup.data).toString('utf8');
  const bundle = JSON.parse(text);
  assert.equal(bundle.format, 'mobileparts-backup-v1');
  assert.ok(Array.isArray(bundle.pos.products));
  assert.ok(!text.includes('SECRET-TOKEN'));
  assert.equal(bundle.pos.apiKey, undefined);

  // 21:00 (Toshkent, UTC+5) dan oldin yuborilmaydi, keyin kuniga bir marta; xatodan keyin 1 soat kutadi.
  const cfg = { backupEnabled: true, backupChatId: '777' };
  assert.equal(backupDue(cfg, new Date('2026-12-24T15:50:00Z')), false);
  assert.equal(backupDue(cfg, new Date('2026-12-24T16:01:00Z')), true);
  assert.equal(backupDue({ ...cfg, lastBackupDay: '2026-12-24' }, new Date('2026-12-24T16:40:00Z')), false);
  assert.equal(backupDue({ ...cfg, backupEnabled: false }, new Date('2026-12-24T16:40:00Z')), false);
  assert.equal(backupDue({ ...cfg, lastBackupError: '2026-12-24T16:01:00.000Z: x' }, new Date('2026-12-24T16:30:00Z')), false);
  assert.equal(backupDue({ ...cfg, lastBackupError: '2026-12-24T16:01:00.000Z: x' }, new Date('2026-12-24T17:10:00Z')), true);

  // Chat ID bo'lmasa — yubormaydi; bo'lsa — shaxsiy chatga hujjat (guruh chatId ga emas).
  assert.equal((await sendBackupNow()).success, false);
  dataStore.setTelegramConfig({ backupChatId: '777', backupEnabled: true });
  let sent: { url: string; chat: unknown; name?: string } | undefined;
  globalThis.fetch = (async (url: string, init: { body: FormData }) => {
    sent = { url, chat: init.body.get('chat_id'), name: (init.body.get('document') as File).name };
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;
  const ok = await sendBackupNow(new Date('2026-12-24T18:35:00Z'));
  assert.equal(ok.success, true, ok.error);
  assert.match(sent!.url, /sendDocument$/);
  assert.equal(sent!.chat, '777');
  assert.equal(sent!.name, 'mobileparts-zaxira-2026-12-24.json.gz');
  assert.equal(dataStore.getTelegramConfig().lastBackupDay, '2026-12-24');

  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: false, description: 'Bad Request: chat not found' }), { status: 400 })) as unknown as typeof fetch;
  const failed = await sendBackupNow();
  assert.equal(failed.success, false);
  assert.match(failed.error!, /\/start/);
});
