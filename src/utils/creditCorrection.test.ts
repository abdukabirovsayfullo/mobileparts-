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
