#!/usr/bin/env node
// Ombordan tovar qidirish (faqat o'qiydi). Kirim faylini tayyorlashda
// chekdagi nomlarni ombordagi aniq nomlar bilan moslash uchun.
//
// Ishlatish (VPS'da):  node product-search.mjs "bn53" "iphone 11" "a3[12]" ...
// Har bir so'rov — katta-kichik harfga qaramaydigan RegExp.
// Natija: Kategoriya | Nomi | Qoldiq | Kirim narxi | Sotish narxi
import fs from 'node:fs';

const APP_DIR = process.env.APP_DIR || '/var/www/mobileparts-pos';
const state = JSON.parse(fs.readFileSync(`${APP_DIR}/data/pos_database.json`, 'utf8'));
const queries = process.argv.slice(2);
if (!queries.length) {
  console.log('Masalan: node product-search.mjs "bn53" "iphone 11"');
  process.exit(0);
}
const seen = new Set();
for (const q of queries) {
  const re = new RegExp(q, 'i');
  const hits = (state.products || []).filter((p) => re.test(p.name) && !seen.has(p.id));
  console.log(`== ${q} (${hits.length})`);
  for (const p of hits) {
    seen.add(p.id);
    console.log(`${p.category}|${p.name}|${p.stock}|${p.purchasePrice}|${p.sellingPrice}`);
  }
}
