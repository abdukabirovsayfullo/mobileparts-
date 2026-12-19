#!/usr/bin/env node
// Ombor qoldig'i tekshiruvi (faqat o'qiydi, hech narsani o'zgartirmaydi).
//
// Deploy zaxiralari (backups/deploy/data-*.tar.gz) va joriy bazani vaqt
// bo'yicha ketma-ket solishtiradi. Har bir oraliqda tovar qoldig'ining
// o'zgarishi shu oraliqdagi harakatlar (kirim, sotuv, qaytarish) bilan
// izohlanishi kerak. Izohlanmagan farq = qo'lda tahrirlash, eski oynadan
// saqlash yoki xato.
//
// Ishlatish (VPS'da):  node stock-audit.mjs [APP_DIR]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const APP_DIR = process.argv[2] || process.env.APP_DIR || '/var/www/mobileparts-pos';
const OUT = '/root/qoldiq-tahlil.txt';
const lines = [];
const out = (s = '') => { lines.push(s); };

const change = (m) => {
  if (m.isHistoricalAggregate) return 0;
  const q = Number(m.quantity) || 0;
  if (m.type === 'kirim') return q;
  if (m.type === 'chiqim') return -q;
  if (m.type === 'vazvrat' && !String(m.notes || '').includes('Yaroqsiz: omborga qaytarilmadi')) return q;
  return 0;
};
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const tz = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || '?');
  return new Date(d.getTime() + 5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
};

// 1. Suratlarni yig'amiz: zaxiralar + joriy baza
const snaps = [];
const backupDir = path.join(APP_DIR, 'backups', 'deploy');
if (fs.existsSync(backupDir)) {
  for (const f of fs.readdirSync(backupDir).filter((f) => /^data-.*\.tar\.gz$/.test(f)).sort()) {
    try {
      const json = execFileSync('tar', ['-xzOf', path.join(backupDir, f), 'data/pos_database.json'], { maxBuffer: 512 * 1024 * 1024 });
      const state = JSON.parse(json.toString('utf8'));
      snaps.push({ label: f.replace(/^data-|\.tar\.gz$/g, ''), state });
    } catch (e) {
      out(`! ${f} o'qilmadi: ${e.message.split('\n')[0]}`);
    }
  }
}
const current = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'data', 'pos_database.json'), 'utf8'));
snaps.push({ label: 'HOZIR', state: current });
for (const s of snaps) s.time = s.state.lastUpdated || '';
snaps.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));

out(`QOLDIQ TAHLILI — ${tz(new Date().toISOString())} (Toshkent vaqti)`);
out(`Solishtirilgan nusxalar: ${snaps.length} ta (${tz(snaps[0].time)} → ${tz(snaps.at(-1).time)})`);
out('');

// 2. Ketma-ket oraliqlarda izohlanmagan o'zgarishlar
const perProduct = new Map(); // id -> { name, events: [] }
let newWithStock = 0;
for (let i = 1; i < snaps.length; i++) {
  const a = snaps[i - 1].state, b = snaps[i].state;
  const oldIds = new Set((a.movements || []).map((m) => m.id));
  const delta = new Map();
  for (const m of b.movements || []) {
    if (oldIds.has(m.id)) continue;
    delta.set(m.productId, (delta.get(m.productId) || 0) + change(m));
  }
  const before = new Map((a.products || []).map((p) => [p.id, p]));
  for (const p of b.products || []) {
    const prev = before.get(p.id);
    const expected = (prev ? Number(prev.stock) || 0 : 0) + (delta.get(p.id) || 0);
    const diff = (Number(p.stock) || 0) - expected;
    if (!diff) continue;
    if (!prev) { newWithStock++; continue; } // yangi yaratilgan tovarning boshlang'ich qoldig'i
    const rec = perProduct.get(p.id) || { name: p.name, events: [] };
    rec.name = p.name;
    rec.events.push({ from: snaps[i - 1].time, to: snaps[i].time, before: Number(prev.stock) || 0, after: Number(p.stock) || 0, moves: delta.get(p.id) || 0, diff });
    perProduct.set(p.id, rec);
  }
}

const list = [...perProduct.values()];
const plus = list.filter((r) => r.events.some((e) => e.diff > 0));
const minus = list.filter((r) => r.events.some((e) => e.diff < 0));
out(`1) IZOHLANMAGAN O'ZGARISHLAR (harakatsiz qoldiq o'zgargan): ${list.length} ta tovar`);
out(`   + ko'paygan (sotilgan tovar qaytib "tirilgan" bo'lishi mumkin): ${plus.length} ta`);
out(`   − kamaygan (sotuvsiz kamaygan): ${minus.length} ta`);
out(`   (yangi yaratilgan tovarlarning boshlang'ich qoldig'i hisobga olinmadi: ${newWithStock} ta)`);
out('');
const fmt = (e) => `   ${tz(e.from)} → ${tz(e.to)}: ${e.before} → ${e.after} (harakatlar ${e.moves >= 0 ? '+' : ''}${e.moves}, izohsiz ${e.diff > 0 ? '+' : ''}${e.diff})`;
list.sort((x, y) => y.events.reduce((s, e) => s + Math.abs(e.diff), 0) - x.events.reduce((s, e) => s + Math.abs(e.diff), 0));
for (const r of list) {
  out(`• ${r.name}`);
  for (const e of r.events) out(fmt(e));
}
if (!list.length) out('   Topilmadi — zaxiralar oralig\'ida barcha qoldiq o\'zgarishlari harakatlar bilan mos.');
out('');

// 3. Joriy bazadagi qo'shimcha tekshiruvlar
const prods = current.products || [];
const negative = prods.filter((p) => Number(p.stock) < 0);
out(`2) MANFIY QOLDIQ: ${negative.length} ta`);
for (const p of negative) out(`   • ${p.name}: ${p.stock}`);
out('');

const byName = new Map();
for (const p of prods) { const k = norm(p.name); byName.set(k, [...(byName.get(k) || []), p]); }
const dups = [...byName.values()].filter((g) => g.length > 1);
out(`3) BIR XIL NOMLI TOVARLAR (bittasi sotilsa, ikkinchisi qoldiqda qoladi): ${dups.length} ta guruh`);
for (const g of dups) out(`   • ${g[0].name}: ` + g.map((p) => `${p.stock} dona`).join(' + '));
out('');

const ids = new Set(prods.map((p) => p.id));
const orphan = new Map();
for (const m of current.movements || []) if (!m.isHistoricalAggregate && !ids.has(m.productId)) orphan.set(m.productName, (orphan.get(m.productName) || 0) + 1);
out(`4) O'CHIRILGAN TOVARLARGA TEGISHLI HARAKATLAR: ${orphan.size} ta tovar nomi`);
for (const [n, c] of [...orphan].slice(0, 15)) out(`   • ${n}: ${c} ta harakat`);
if (orphan.size > 15) out(`   ... va yana ${orphan.size - 15} ta`);

fs.writeFileSync(OUT, lines.join('\n') + '\n');
// Telefonda o'qish oson bo'lishi uchun ekranga faqat qisqa xulosa
const short = lines.slice(0, 8);
console.log(short.join('\n'));
console.log(`\nEng katta farqlar (to'liq ro'yxat: ${OUT}):`);
for (const r of list.slice(0, 10)) {
  const up = r.events.filter((e) => e.diff > 0).reduce((s, e) => s + e.diff, 0);
  const down = r.events.filter((e) => e.diff < 0).reduce((s, e) => s + e.diff, 0);
  console.log(`• ${r.name}: ` + [up && `+${up}`, down && `${down}`].filter(Boolean).join(' / ') + ` (hozir ${current.products.find((p) => p.name === r.name)?.stock ?? '?'} dona)`);
}
console.log(`\nManfiy qoldiq: ${negative.length} | Bir xil nomli guruhlar: ${dups.length} | O'chirilgan tovar harakatlari: ${orphan.size}`);
