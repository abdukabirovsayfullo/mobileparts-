import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyCustomerCredit, customerCreditBalance, customerNetBalance, makeCustomerCredit } from '../src/utils/saleAccounting';
import { mergeDeviceState } from './deviceMerge';
import { buildCashBook } from '../src/utils/cashBook';
import { debtPaymentsForDay } from '../src/utils/debtPayments';
import type { DebtRecord } from '../src/types';

const debt = (over: Partial<DebtRecord>): DebtRecord => ({
  id: 'd1', movementId: 'manual-d1', customerName: 'Anvar', customerPhone: '+998901234567', totalDebt: 120000, paidAmount: 0,
  remainingAmount: 120000, dueDate: '', createdAt: '2026-12-20T08:00:00.000Z', status: 'faol', paymentHistory: [], ...over
});

test("haqqi 100 000 bo'lgan mijozning 120 000 lik nasiyasidan faqat 20 000 qarz qoladi", () => {
  const credit = makeCustomerCredit({ id: 'c1', customerName: 'Anvar', customerPhone: '901234567', currency: 'UZS', amount: 100000, method: 'naqd', nowIso: '2026-12-20T07:00:00.000Z' });
  assert.equal(credit.status, 'yopildi');
  assert.equal(customerCreditBalance([credit], 'Anvar', '901234567'), 100000);
  assert.equal(customerNetBalance([credit], 'Anvar', '901234567'), -100000);
  const applied = applyCustomerCredit([credit], debt({}), '2026-12-20T08:00:00.000Z');
  assert.equal(applied.remainingAmount, 20000);
  assert.equal(applied.paidAmount, 100000);
  assert.equal(applied.status, 'qisman_tolandi');
  assert.deepEqual(applied.paymentHistory!.at(-1), { date: '2026-12-20T08:00:00.000Z', amount: 100000, method: 'avans' });
  // Haqqi ishlatildi: ikkinchi marta ayrilmaydi.
  assert.equal(customerCreditBalance([credit, applied], 'Anvar', '901234567'), 0);
  assert.equal(applyCustomerCredit([credit, applied], debt({ id: 'd2' }), 'x').remainingAmount, 120000);
  // Kichik xarid: haqqining bir qismi qoladi.
  const small = applyCustomerCredit([credit], debt({ id: 'd3', totalDebt: 30000, remainingAmount: 30000 }), 'x');
  assert.equal(small.status, 'yopildi');
  assert.equal(customerCreditBalance([credit, small], 'Anvar', '901234567'), 70000);
});

test("avans pul kassaga bir marta kiradi; nasiyaga hisoblanishi yangi pul emas", () => {
  const credit = makeCustomerCredit({ id: 'c1', customerName: 'Anvar', customerPhone: '901234567', currency: 'UZS', amount: 100000, method: 'naqd', nowIso: '2026-12-20T07:00:00.000Z' });
  const applied = applyCustomerCredit([credit], debt({}), '2026-12-20T08:00:00.000Z');
  const book = buildCashBook([], [credit, applied], '2026-12-20');
  assert.equal(book.debtCashTotal, 100000);
  const rows = debtPaymentsForDay([credit, applied], [], '2026-12-20');
  assert.equal(rows.reduce((s, r) => s + r.amount, 0), 100000);
  assert.equal(rows[0].advance, false);
});

test("sinxronlashda avans yozuvi yopiq qoladi va ziddiyat sifatida ko'rsatilmaydi", () => {
  const credit = makeCustomerCredit({ id: 'c1', customerName: 'Anvar', customerPhone: '901234567', currency: 'UZS', amount: 100000, method: 'naqd', nowIso: '2026-12-20T07:00:00.000Z' });
  const pos = { products: [], movements: [], debts: [], supplierDebts: [], customers: [], expenses: [] };
  const empty: any = { pos, auth: {}, repairs: { orders: [] } };
  const local: any = { ...empty, pos: { ...pos, debts: [credit] } };
  const vps: any = { ...empty, pos: { ...pos, debts: [{ ...credit, paymentHistory: [...credit.paymentHistory!] }] } };
  const result: any = mergeDeviceState(local, local, vps);
  const merged = result.state.pos.debts.find((d: DebtRecord) => d.id === 'c1');
  assert.equal(merged.status, 'yopildi');
  assert.equal(merged.remainingAmount, 0);
  assert.equal(customerCreditBalance(result.state.pos.debts, 'Anvar', '901234567'), 100000);
  assert.equal((result.conflicts || []).length, 0);
});

test("server: ortiqcha to'lov haqqi bo'ladi va keyingi nasiya savdosidan ayriladi", async (ctx) => {
  const cwd = process.cwd();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'customer-credit-'));
  process.chdir(temp);
  ctx.after(async () => { await new Promise(r => setTimeout(r, 500)); process.chdir(cwd); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const { dataStore } = await import('./dataStore.ts?credit=' + Date.now());
  const user: any = { id: 'owner', name: 'Rahbar', role: 'owner' };
  const k = dataStore.recordKirim({ items: [{ name: 'CREDIT TEST LCD', quantity: 10, unitCost: 50000, sellingPrice: 200000 }] });
  const productId = k.movements[0].productId;
  const first = dataStore.recordSale({ items: [{ productId, quantity: 1 }], paymentMethod: 'nasiya', customerName: 'Anvar', customerPhone: '901234567' });
  assert.equal(first.debtRecord!.remainingAmount, 200000);

  const paid = dataStore.recordCustomerPayment({ name: 'Anvar', phone: '901234567', amount: 300000, method: 'naqd' }, user);
  assert.equal(paid.applied, 200000);
  assert.equal(paid.leftover, 100000);
  assert.equal(paid.credit, 100000);
  assert.equal(customerNetBalance(dataStore.getState().debts, 'Anvar', '901234567'), -100000);

  const second = dataStore.recordSale({ items: [{ productId, quantity: 1, unitPrice: 120000 }], paymentMethod: 'nasiya', customerName: 'Anvar', customerPhone: '901234567' });
  assert.equal(second.debtRecord!.remainingAmount, 20000);
  assert.equal(second.movements[0].previousCustomerDebt, -100000);
  assert.equal(second.movements[0].customerTotalDebt, 20000);
  assert.equal(customerCreditBalance(dataStore.getState().debts, 'Anvar', '901234567'), 0);

  // Qo'lda yozilgan nasiyaga ham haqqi hisoblanadi.
  dataStore.recordCustomerPayment({ name: 'Anvar', phone: '901234567', amount: 50000, method: 'click_payme' }, user);
  const manual = dataStore.addManualDebt({ customerName: 'Anvar', customerPhone: '901234567', totalDebt: 10000 }, user);
  assert.equal(manual.status, 'yopildi');
  assert.equal(customerCreditBalance(dataStore.getState().debts, 'Anvar', '901234567'), 20000);
});
