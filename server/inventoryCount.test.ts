import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test("inventarizatsiya: farq yoziladi, sanoq paytidagi sotuv yo'qolmaydi, sanalmagan tovarga tegilmaydi", async (ctx) => {
  const cwd = process.cwd();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'inventory-'));
  process.chdir(temp);
  ctx.after(async () => { await new Promise(r => setTimeout(r, 500)); process.chdir(cwd); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const { dataStore } = await import('./dataStore.ts?inv=' + Date.now());
  const k = dataStore.recordKirim({ items: [
    { name: 'INV LCD A', quantity: 10, unitCost: 50000, sellingPrice: 80000 },
    { name: 'INV KABEL B', quantity: 5, unitCost: 10000, sellingPrice: 20000 },
    { name: 'INV BATAREYA C', quantity: 7, unitCost: 30000, sellingPrice: 45000 }
  ] });
  const [a, b, c] = k.movements.map(m => m.productId);
  const stock = (id: string) => dataStore.getProductById(id)!.stock;

  // Sanoq boshlandi: A=10, B=5. Sanash paytida A dan 1 ta sotildi (CRMda 9).
  dataStore.recordSale({ items: [{ productId: a, quantity: 1 }], paymentMethod: 'naqd' });
  const record = dataStore.applyInventoryCount({ startedAt: '2026-12-24T10:00:00Z', lines: [
    { productId: a, expected: 10, counted: 8 },  // 2 ta kam
    { productId: b, expected: 5, counted: 6 }    // 1 ta ortiqcha
  ] }, { name: 'Rahbar' });

  assert.equal(stock(a), 7);   // 9 + (8 − 10): sotilgani ham, kamomad ham hisobda
  assert.equal(stock(b), 6);
  assert.equal(stock(c), 7);   // sanalmagan — o'zgarmadi
  assert.deepEqual(record.totals, { lines: 2, shortQty: 2, shortCost: 100000, overQty: 1, overCost: 10000 });
  assert.equal(record.lines[0].before, 9);
  assert.equal(record.lines[0].after, 7);
  assert.equal(dataStore.getInventoryCounts()[0].id, record.id);

  assert.throws(() => dataStore.applyInventoryCount({ lines: [{ productId: a, expected: 1, counted: -1 }] }), /butun son/);
  assert.throws(() => dataStore.applyInventoryCount({ lines: [{ productId: a, expected: 1, counted: 1 }, { productId: a, expected: 1, counted: 2 }] }), /ikki marta/);
  assert.throws(() => dataStore.applyInventoryCount({ lines: [{ productId: 'yoq', expected: 1, counted: 1 }] }), /topilmadi/);
  assert.equal(stock(a), 7);
});
