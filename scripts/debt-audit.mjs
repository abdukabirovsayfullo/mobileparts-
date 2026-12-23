#!/usr/bin/env node
// Bitta mijozning nasiyalarini tekshirish (faqat o'qiydi, hech narsa yozmaydi).
// Chekdagi "Eski qarz" qayerdan kelganini ko'rsatadi.
//
// Ishlatish (VPS'da):  node debt-audit.mjs "umidjon" 911690001
//   1-argument: ism bo'lagi (katta-kichik harf farqi yo'q)
//   2-argument: telefon (ixtiyoriy, oxirgi 9 raqam olinadi)
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const APP_DIR = process.env.APP_DIR || '/var/www/mobileparts-pos';
const [nameArg = '', phoneArg = ''] = process.argv.slice(2);
if (!nameArg && !phoneArg) {
  console.log('Masalan: node debt-audit.mjs "umidjon" 911690001');
  process.exit(0);
}
const norm = (s) => String(s || '').toLowerCase().replace(/[‘’ʻʼ`']/g, '').replace(/\s+/g, ' ').trim();
const tail = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 9 ? d.slice(-9) : ''; };
const wantName = norm(nameArg);
const wantPhone = tail(phoneArg);
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
const matches = (d) => (wantName && norm(d.customerName).includes(wantName)) || (wantPhone && tail(d.customerPhone) === wantPhone);

const state = JSON.parse(fs.readFileSync(`${APP_DIR}/data/pos_database.json`, 'utf8'));
const debts = (state.debts || []).filter(matches);
const movements = new Map((state.movements || []).map((m) => [m.id, m]));

console.log(`=== Hozirgi baza: ${debts.length} ta nasiya yozuvi topildi ===`);
let active = 0;
const byMovement = new Map();
for (const d of debts.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))) {
  const hist = (d.paymentHistory || []).reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const m = d.movementId ? movements.get(d.movementId) : undefined;
  const flags = [];
  if (Math.abs(hist - (d.paidAmount || 0)) > 1) flags.push(`TO'LOVLAR YIG'INDISI ${fmt(hist)} ≠ paidAmount ${fmt(d.paidAmount)}`);
  if (Math.abs((d.totalDebt || 0) - (d.paidAmount || 0) - (d.remainingAmount || 0)) > 1) flags.push('total - paid ≠ remaining');
  if (d.status === 'yopildi' && d.remainingAmount > 0) flags.push('yopildi, lekin qoldiq bor');
  if (d.status !== 'yopildi' && d.remainingAmount <= 0) flags.push('qoldiq 0, lekin ochiq');
  if (d.movementId && !m) flags.push('savdo yozuvi (movement) topilmadi');
  if (d.cancelledAt) flags.push('bekor qilingan');
  if (d.movementId) byMovement.set(d.movementId, [...(byMovement.get(d.movementId) || []), d.id]);
  if (d.status !== 'yopildi' && (d.currency || 'UZS') === 'UZS') active += Math.max(0, d.remainingAmount || 0);
  console.log(`\n${d.createdAt?.slice(0, 16)} | ${d.customerName} | ${d.customerPhone || '-'} | ${d.currency || 'UZS'}`);
  console.log(`  id=${d.id} movement=${d.movementId || '-'} holat=${d.status}`);
  console.log(`  jami=${fmt(d.totalDebt)} to'langan=${fmt(d.paidAmount)} qoldiq=${fmt(d.remainingAmount)}`);
  if (m) console.log(`  savdo: ${m.date?.slice(0, 16)} ${m.productName || ''} x${m.quantity} = ${fmt(m.totalRevenue)}`);
  for (const p of d.paymentHistory || []) console.log(`    to'lov ${String(p.date).slice(0, 16)} ${fmt(p.amount)} ${p.method} ${p.employeeName || ''}`);
  for (const a of d.auditLog || []) console.log(`    tahrir ${String(a.date).slice(0, 16)} ${a.action} ${a.by || ''}: ${a.details}`);
  if (d.notes) console.log(`  izoh: ${d.notes}`);
  if (flags.length) console.log(`  !!! ${flags.join('; ')}`);
}
for (const [mid, ids] of byMovement) if (ids.length > 1) console.log(`\n!!! BIR SAVDOGA ${ids.length} TA NASIYA: movement=${mid} -> ${ids.join(', ')}`);
const names = [...new Set(debts.map((d) => `${d.customerName} | ${tail(d.customerPhone) || 'telefonsiz'}`))];
console.log(`\nIsm/telefon variantlari:\n  ${names.join('\n  ')}`);
console.log(`\nOchiq qoldiq jami (UZS): ${fmt(active)}`);

// Zaxiralarda shu mijozning qoldig'i qanday o'zgargan
const dir = `${APP_DIR}/backups/deploy`;
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.tar.gz')).sort() : [];
if (files.length) {
  console.log('\n=== Zaxiralar bo\'yicha ochiq qoldiq ===');
  for (const f of files) {
    try {
      const raw = execSync(`tar -xzOf ${JSON.stringify(path.join(dir, f))} data/pos_database.json`, { maxBuffer: 1 << 30 }).toString();
      const s = JSON.parse(raw);
      const ds = (s.debts || []).filter(matches);
      const open = ds.filter((d) => d.status !== 'yopildi' && (d.currency || 'UZS') === 'UZS').reduce((a, d) => a + Math.max(0, d.remainingAmount || 0), 0);
      console.log(`${f}: ${ds.length} yozuv, ochiq qoldiq ${fmt(open)}`);
    } catch { console.log(`${f}: o'qib bo'lmadi`); }
  }
}
