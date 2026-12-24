#!/usr/bin/env node
// Telegramdan yuklangan kunlik zaxirani (mobileparts-zaxira-YYYY-MM-DD.json.gz) tiklaydi.
// Ishlatish (serverda, CRM papkasida, avval CRMni to'xtating):
//   pm2 stop mobileparts-pos
//   node scripts/restore-telegram-backup.mjs /root/mobileparts-zaxira-2026-12-24.json.gz
//   pm2 start mobileparts-pos
// Joriy fayllar avval data/restore-before-<vaqt>/ ga ko'chiriladi. API kalit va bot tokeni
// zaxirada bo'lmaydi — ular joriy bazadan olib qolinadi. PIN-kodlar (auth.json) o'zgarmaydi.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
  console.error('Zaxira faylini ko\'rsating: node scripts/restore-telegram-backup.mjs <fayl.json.gz>');
  process.exit(1);
}
const bundle = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
if (bundle.format !== 'mobileparts-backup-v1' || !bundle.pos || !Array.isArray(bundle.pos.products)) {
  console.error('Bu MOBILE PARTS zaxira fayli emas.');
  process.exit(1);
}
const dataDir = path.resolve('data');
const posFile = path.join(dataDir, 'pos_database.json');
const repairsFile = path.join(dataDir, 'repairs.json');
const current = fs.existsSync(posFile) ? JSON.parse(fs.readFileSync(posFile, 'utf8')) : {};
const keep = path.join(dataDir, `restore-before-${new Date().toISOString().replace(/[:.]/g, '-')}`);
fs.mkdirSync(keep, { recursive: true, mode: 0o700 });
for (const f of [posFile, repairsFile]) if (fs.existsSync(f)) fs.copyFileSync(f, path.join(keep, path.basename(f)));

const pos = bundle.pos;
pos.apiKey = current.apiKey || pos.apiKey;
if (pos.telegramConfig) pos.telegramConfig.botToken = current.telegramConfig?.botToken || '';
const write = (target, value) => {
  fs.writeFileSync(target + '.tmp', JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(target + '.tmp', target);
};
write(posFile, pos);
if (bundle.repairs) write(repairsFile, bundle.repairs);
console.log(`Tiklandi: ${bundle.createdAt} holati. Tovarlar: ${pos.products.length}, nasiyalar: ${(pos.debts || []).length}.`);
console.log(`Oldingi fayllar: ${keep}`);
console.log('Endi CRMni ishga tushiring: pm2 start mobileparts-pos');
