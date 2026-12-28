import test from 'node:test';
import assert from 'node:assert/strict';
import type { DebtRecord, StoreSettings } from '../src/types';
import { ownerWeeklyPdf, weekRange } from './weeklyStatements';
import { lastSunday } from './customerTelegramLogic';
import { buildCustomerStatement, statementLines } from '../src/utils/customerStatement';

const store = { name: 'Test do‘kon', phone: '+998900000000', address: 'Test' } as StoreSettings;
const debt = (id: string, name: string, phone: string, createdAt: string, total: number, paid: { date: string; amount: number }[] = []): DebtRecord => ({
  id, customerName: name, customerPhone: phone, totalDebt: total,
  paidAmount: paid.reduce((s, p) => s + p.amount, 0), remainingAmount: total - paid.reduce((s, p) => s + p.amount, 0),
  status: total - paid.reduce((s, p) => s + p.amount, 0) > 0 ? 'faol' : 'yopildi', createdAt, dueDate: createdAt.slice(0, 10), notes: 'Test',
  paymentHistory: paid.map(p => ({ ...p, method: 'naqd' as const }))
} as unknown as DebtRecord);

test('yakshanba 14:50 kesimi', () => {
  const cutoff = lastSunday(Date.parse('2027-01-05T10:00:00Z'), 14, 50);
  assert.equal(new Date(cutoff).toISOString(), '2027-01-03T09:50:00.000Z');
  assert.deepEqual(weekRange(cutoff), { from: '2026-12-28', to: '2027-01-03' });
  // 14:49 da hali o'tgan haftaniki.
  assert.equal(lastSunday(Date.parse('2027-01-03T09:49:00Z'), 14, 50), Date.parse('2026-12-27T09:50:00Z'));
});

test('davr boshidagi qarz: avvalgi qarz + haftada olgan − to\'lagan = hozirgi qarz', () => {
  const debts = [
    debt('a', 'Test Mijoz', '+998901234567', '2026-12-20T08:00:00Z', 300000, [{ date: '2026-12-29T08:00:00Z', amount: 100000 }]),
    debt('b', 'Test Mijoz', '+998901234567', '2026-12-30T08:00:00Z', 50000)
  ];
  const s = buildCustomerStatement(debts, [], 'Test Mijoz', '+998901234567', 'UZS', '2026-12-28', '');
  const lines = statementLines(s, '2027-01-03');
  assert.equal(lines[0].kind, 'open');
  assert.equal(lines[0].debt, 300000);
  const debtSum = lines.reduce((t, l) => t + (l.debt || 0), 0), paySum = lines.reduce((t, l) => t + (l.pay || 0), 0);
  assert.equal(debtSum - paySum, s.currentDebt);
  assert.equal(s.currentDebt, 250000);
});

test('Rahbar uchun haftalik PDF: qarzdorlar va haftada harakat qilganlar', () => {
  const debts = [
    debt('a', 'Test Bir', '+998901111111', '2026-12-29T08:00:00Z', 120000),
    debt('b', 'Test Ikki', '+998902222222', '2026-11-01T08:00:00Z', 80000, [{ date: '2026-11-02T08:00:00Z', amount: 80000 }])
  ];
  const report = ownerWeeklyPdf(debts, [], store, Date.parse('2027-01-03T09:50:00Z'));
  assert.equal(report.data.subarray(0, 5).toString(), '%PDF-');
  assert.equal(report.customers, 1, 'qarzi yo‘q va haftada harakatsiz mijoz kirmaydi');
  assert.match(report.caption, /Jami qarz: 120 000/);
});

test('Rahbar hisoboti: kesimdan keyin bir marta, eskirgani yuborilmaydi', async () => {
  process.env.POS_OWNER_PIN ||= '6719';
  const { ownerWeeklyDue } = await import('./telegramBackup');
  const schedule = { hour: 14, minute: 50 };
  const cutoff = Date.parse('2027-01-03T09:50:00Z');
  const cfg = { backupChatId: '123456789', lastOwnerWeeklyCutoff: cutoff - 7 * 86400000 };
  assert.equal(ownerWeeklyDue(cfg, schedule, new Date(cutoff - 60000)), null);
  assert.equal(ownerWeeklyDue(cfg, schedule, new Date(cutoff + 30000)), cutoff);
  assert.equal(ownerWeeklyDue({ ...cfg, lastOwnerWeeklyCutoff: cutoff }, schedule, new Date(cutoff + 30000)), null);
  assert.equal(ownerWeeklyDue(cfg, schedule, new Date(cutoff + 7 * 3600000)), null);
  assert.equal(ownerWeeklyDue({ ...cfg, backupChatId: '' }, schedule, new Date(cutoff + 30000)), null);
});
