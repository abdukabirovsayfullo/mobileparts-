import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeBrowserSnapshot } from './browserSync';
const state = (stock: number, movements: any[] = []) => ({ products: [{ id: 'p', stock, name: 'Test' }], movements, debts: [], supplierDebts: [], categories: ['EKRAN'], storeInfo: {} });
test('new catalog card survives a server revision conflict', () => {
  const base = state(5), local = state(5), remote = state(4, [{ id: 's', productId: 'p', type: 'chiqim', quantity: 1 }]);
  local.products.push({ id: 'new', name: 'New', stock: 0 });
  const merged = mergeBrowserSnapshot(base, local, remote);
  assert.equal(merged.products.find(p => p.id === 'new')?.stock, 0);
  assert.equal(merged.products.find(p => p.id === 'p')?.stock, 4);
});
test('return and concurrent sale both survive refresh', () => {
  const ret = { id: 'r', productId: 'p', type: 'vazvrat', quantity: 2 };
  const sale = { id: 's', productId: 'p', type: 'chiqim', quantity: 1 };
  const merged = mergeBrowserSnapshot(state(5), state(7, [ret]), state(4, [sale]));
  assert.equal(merged.products[0].stock, 6);
  assert.deepEqual(new Set(merged.movements.map(m => m.id)), new Set(['r', 's']));
});
test('a return already accepted before a lost response is counted once', () => {
  const ret = { id: 'r', productId: 'p', type: 'vazvrat', quantity: 2 };
  const sale = { id: 's', productId: 'p', type: 'chiqim', quantity: 1 };
  const merged = mergeBrowserSnapshot(state(5), state(7, [ret]), state(6, [sale, ret]));
  assert.equal(merged.products[0].stock, 6);
  assert.equal(merged.movements.length, 2);
});
test('a shared debt refund is not deducted twice during a conflict', () => {
  const base: any = state(5), local: any = state(5), remote: any = state(5);
  const debt = { id: 'd', totalDebt: 10000, paidAmount: 0, remainingAmount: 10000, status: 'faol', paymentHistory: [] };
  base.debts = [debt];
  const payment = { amount: 2000, date: '2026-11-13T10:00:00Z', method: 'vazvrat' };
  local.debts = [{ ...debt, paidAmount: 2000, remainingAmount: 8000, status: 'qisman_tolandi', paymentHistory: [payment] }];
  remote.debts = structuredClone(local.debts);
  remote.categories.push('NEW');
  const merged = mergeBrowserSnapshot(base, local, remote);
  assert.equal(merged.debts[0].paidAmount, 2000);
  assert.equal(merged.debts[0].remainingAmount, 8000);
});

test('sync conflict cannot transfer an existing debt to another customer', () => {
  const b: any = state(1); b.debts=[{id:'d',customerName:'ALI',customerPhone:'901234567',movementId:'sale',paidAmount:0,remainingAmount:1000,totalDebt:1000,paymentHistory:[]}];
  const l=structuredClone(b), r=structuredClone(b);
  l.debts[0].customerName='VALI';l.debts[0].customerPhone='999999999';
  l.debts[0].paidAmount=100;l.debts[0].remainingAmount=900;
  const result=mergeBrowserSnapshot(b,l,r).debts[0];
  assert.equal(result.customerName,'ALI');assert.equal(result.customerPhone,'901234567');assert.equal(result.paidAmount,100);
});

test('a cancelled debt stays closed after a sync conflict', () => {
  const base: any = state(5), local: any = state(5), remote: any = state(5);
  const debt = { id: 'd', customerName: 'UMIDJON 888', customerPhone: '911690001', totalDebt: 250000, paidAmount: 0, remainingAmount: 250000, status: 'faol', paymentHistory: [] };
  base.debts = [debt];
  local.debts = [{ ...debt, remainingAmount: 0, status: 'yopildi', cancelledAt: '2026-11-14T10:11:00Z', auditLog: [{ date: '2026-11-14T10:11:00Z', action: 'bekor', details: 'Bekor qilindi (qoldiq 250000 edi). Sabab: xato' }] }];
  remote.debts = [debt];
  remote.categories.push('NEW');
  const merged = mergeBrowserSnapshot(base, local, remote);
  assert.equal(merged.debts[0].remainingAmount, 0);
  assert.equal(merged.debts[0].status, 'yopildi');
});

test("bir to'lov ikkala nusxada bo'lsa tarixda ham bir marta qoladi (60k + 40k misoli)", () => {
  const base: any = state(5), local: any = state(5), remote: any = state(5);
  const d1 = { id: 'a', customerName: 'TEST', customerPhone: '', totalDebt: 60000, paidAmount: 0, remainingAmount: 60000, status: 'faol', paymentHistory: [] };
  const d2 = { id: 'b', customerName: 'TEST', customerPhone: '', totalDebt: 160000, paidAmount: 0, remainingAmount: 160000, status: 'faol', paymentHistory: [] };
  base.debts = [d1, d2];
  const at = '2026-12-24T12:00:00.000Z';
  local.debts = [
    { ...d1, paidAmount: 60000, remainingAmount: 0, status: 'yopildi', paymentHistory: [{ date: at, amount: 60000, method: 'naqd' }] },
    { ...d2, paidAmount: 40000, remainingAmount: 120000, status: 'qisman_tolandi', paymentHistory: [{ date: at, amount: 40000, method: 'naqd' }] }
  ];
  remote.debts = structuredClone(local.debts);
  remote.categories.push('NEW');
  const merged = mergeBrowserSnapshot(base, local, remote);
  assert.deepEqual(merged.debts.map((d: any) => [d.paidAmount, d.remainingAmount, d.paymentHistory.length]), [[60000, 0, 1], [40000, 120000, 1]]);
});
