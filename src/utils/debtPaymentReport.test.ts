import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyDebtPaymentReport } from './debtPaymentReport';
import { makeCustomerCredit } from './saleAccounting';
import type { DebtRecord } from '../types';

const debt = (id: string, total: number, createdAt: string, payments: Array<[string, number, string?]>, over: Partial<DebtRecord> = {}): DebtRecord => {
  const paid = payments.reduce((s, p) => s + p[1], 0);
  return { id, movementId: `manual-${id}`, customerName: 'Umidjon Usta', customerPhone: '+998911690001', totalDebt: total, paidAmount: paid,
    remainingAmount: Math.max(0, total - paid), dueDate: '', createdAt, status: total - paid <= 0 ? 'yopildi' : paid ? 'qisman_tolandi' : 'faol',
    paymentHistory: payments.map(([date, amount, method]) => ({ date, amount, method: (method || 'naqd') as any })), ...over };
};

test("to'lovdan oldingi va keyingi umumiy qarz: bir to'lov ikki nasiyaga taqsimlansa ham bitta qator", () => {
  // Kecha 200 000 va 100 000 nasiya; bugun 250 000 to'ladi (server qismlarni 2 ms farq bilan yozadi), keyin yana 30 000.
  const a = debt('a', 200000, '2026-12-23T05:00:00.000Z', [['2026-12-24T06:00:00.000Z', 200000]]);
  const b = debt('b', 100000, '2026-12-23T06:00:00.000Z', [['2026-12-24T06:00:00.002Z', 50000], ['2026-12-24T09:00:00.000Z', 30000, 'click_payme']]);
  const r = dailyDebtPaymentReport([a, b], [], '2026-12-24');
  assert.equal(r.events.length, 2);
  const [late, early] = r.events;
  assert.deepEqual([early.before, early.amount, early.after], [300000, 250000, 50000]);
  assert.equal(early.parts.length, 2);
  assert.deepEqual(early.parts.map(p => p.remainingAfter), [0, 50000]);
  assert.deepEqual([late.before, late.amount, late.after], [50000, 30000, 20000]);
  assert.deepEqual(r.totals.UZS, { naqd: 250000, click_payme: 30000, total: 280000, customers: 1, closed: 0, credit: 0 });
  assert.equal(r.duplicates, 0);
});

test("ortiqcha to'lov: keyingi qarz manfiy (haqqi), qaytarish va bekor qilingan nasiya qatorga kirmaydi", () => {
  const a = debt('a', 150000, '2026-12-20T05:00:00.000Z', [['2026-12-24T07:00:00.000Z', 150000], ['2026-12-22T07:00:00.000Z', 0, 'vazvrat']]);
  const credit = makeCustomerCredit({ id: 'c', customerName: 'Umidjon Usta', customerPhone: '+998911690001', currency: 'UZS', amount: 50000, method: 'naqd', nowIso: '2026-12-24T07:00:00.004Z' });
  const cancelled = debt('x', 999000, '2026-12-21T05:00:00.000Z', [], { cancelledAt: '2026-12-21T06:00:00.000Z', status: 'yopildi', remainingAmount: 0 });
  const r = dailyDebtPaymentReport([a, credit, cancelled], [], '2026-12-24');
  assert.equal(r.events.length, 1);
  assert.deepEqual([r.events[0].before, r.events[0].amount, r.events[0].after], [150000, 200000, -50000]);
  assert.equal(r.totals.UZS.closed, 1);
  assert.equal(r.totals.UZS.credit, 50000);
});

test("bir xil summa 15 daqiqa ichida yana yozilsa — ikki marta kiritilgan bo'lishi mumkin deb belgilanadi", () => {
  const a = debt('a', 300000, '2026-12-20T05:00:00.000Z', [['2026-12-24T07:00:00.000Z', 100000], ['2026-12-24T07:03:00.000Z', 100000], ['2026-12-24T12:00:00.000Z', 100000]]);
  const r = dailyDebtPaymentReport([a], [], '2026-12-24');
  assert.equal(r.events.length, 3);
  assert.equal(r.duplicates, 1);
  assert.ok(r.events.find(e => e.date === '2026-12-24T07:03:00.000Z')!.duplicateOf);
});
