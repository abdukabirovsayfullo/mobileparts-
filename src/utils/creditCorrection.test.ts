import test from 'node:test';
import assert from 'node:assert/strict';
import type { DebtRecord } from '../types';
import { applyCustomerCredit, customerCreditBalance, makeCreditCorrection } from './saleAccounting';
import { buildCashBook } from './cashBook';
import { buildCustomerStatement } from './customerStatement';
import { calculateShiftTotals } from '../../server/shiftLogic';
import { buildReport } from '../../server/reportLogic';

test("haqqi tuzatish: kassaga qo'shilmaydi, keyingi nasiyadan ayriladi, hisobda ko'rinadi", () => {
  const now = '2026-12-27T12:00:00.000Z';
  const fix = makeCreditCorrection({ id: 'c1', customerName: 'Test Mijoz', customerPhone: '+998901234567', currency: 'UZS', amount: 100000, reason: "ortiqcha to'lov tuzatish", nowIso: now, actor: { name: 'Rahbar' } });
  const debts: DebtRecord[] = [fix];

  assert.equal(customerCreditBalance(debts, 'test mijoz', '+998 90 123 45 67'), 100000);
  assert.equal(buildCashBook([], debts, '2026-12-27').debtCashTotal, 0);
  assert.equal(calculateShiftTotals([], [], null, '2026-12-27', 0, debts).debtCashReceived, 0);
  assert.equal(buildReport({ products: [], movements: [], debts, expenses: [], cashShifts: [] }, '2026-12-27', '2026-12-27').debts.paid, 0);

  const st = buildCustomerStatement(debts, [], 'Test Mijoz', '+998901234567', 'UZS');
  assert.equal(st.currentDebt, 0);
  assert.equal(st.credit, 100000);
  assert.equal(st.payments.length, 0);

  const next: DebtRecord = { id: 'd2', movementId: 'manual-d2', customerName: 'Test Mijoz', customerPhone: '+998901234567', totalDebt: 150000, paidAmount: 0, remainingAmount: 150000, dueDate: '', createdAt: '2026-12-28T10:00:00.000Z', status: 'faol', paymentHistory: [] };
  const applied = applyCustomerCredit(debts, next, next.createdAt);
  assert.equal(applied.remainingAmount, 50000);
  assert.equal(customerCreditBalance([fix, applied], 'Test Mijoz', '+998901234567'), 0);
});

test("takroriy to'lov tarixi tozalanadi, paidAmount va haqiqiy takror to'lovlar saqlanadi", async () => {
  const { dedupeDebtPaymentHistory } = await import('./saleAccounting');
  const at = '2026-12-24T12:00:00.000Z';
  const base = { id: 'x', movementId: 's', customerName: 'T', customerPhone: '', dueDate: '', createdAt: at, status: 'yopildi' as const };
  const dup = dedupeDebtPaymentHistory({ ...base, totalDebt: 160000, paidAmount: 160000, remainingAmount: 0, paymentHistory: [
    { date: at, amount: 40000, method: 'naqd' }, { date: at, amount: 40000, method: 'naqd' }, { date: '2026-12-27T11:53:00.000Z', amount: 120000, method: 'naqd' }] });
  assert.deepEqual(dup.paymentHistory!.map(p => p.amount), [40000, 120000]);
  // Ikki xil to'lov bir xil summada, lekin tarix paidAmount bilan teng — tegilmaydi.
  const ok = { ...base, totalDebt: 100000, paidAmount: 100000, remainingAmount: 0, paymentHistory: [{ date: at, amount: 50000, method: 'naqd' as const }, { date: at, amount: 50000, method: 'naqd' as const }] };
  assert.equal(dedupeDebtPaymentHistory(ok), ok);
});
