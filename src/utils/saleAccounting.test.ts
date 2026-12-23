import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customerDebtTotal, saleAccounting, movementPaymentSummary, debtOverdueDays, groupDebtsByCustomer, clampDebtPayment, debtPeriodReport, activeCustomerDebtReport, customerDebtHistory, planCustomerPayment, applyDebtPayment, editDebt, cancelDebt } from './saleAccounting';
import { thermalReceiptHtml } from './thermalReceiptHtml';
import { DebtRecord, StockMovement, SaleReceiptData } from '../types';

const debt = (remaining: number, name = 'Akromjon'): DebtRecord => ({ id: String(remaining), customerName: name, customerPhone: '', totalDebt: 50000, paidAmount: 50000 - remaining, remainingAmount: remaining, dueDate: '2026-10-10', createdAt: '2026-09-30T10:00:00Z', status: remaining ? 'faol' : 'yopildi' });
const movement = (line: ReturnType<typeof saleAccounting>['lines'][number], id: string): StockMovement => ({ id, type: 'chiqim', productId: id, productName: 'Sinov', category: '', quantity: 1, unitCost: 10000, unitPrice: line.revenue, totalCost: 10000, totalRevenue: line.revenue, profit: line.revenue - 10000, timestamp: '2026-09-30T10:00:00Z', counterparty: 'Akromjon', paymentMethod: 'nasiya', paidAmount: line.paid, debtRemaining: line.debt, previousCustomerDebt: 50000, customerTotalDebt: 120000 });

test('partial payment is preserved on saved movements and reprints; balance follows later debt payments', () => {
  const a = saleAccounting([60000, 40000], 30000);
  const rows = a.lines.map((line, i) => movement(line, String(i)));
  const records = [debt(50000), debt(70000)];
  const receipt = movementPaymentSummary(rows[0], rows, records);
  assert.equal(receipt.paidAmount, 30000);
  assert.equal(receipt.debtRemaining, 70000);
  assert.equal(receipt.customerTotalDebt, 120000);
  const afterPayment = movementPaymentSummary(rows[0], rows, [debt(50000), debt(50000)]);
  assert.equal(afterPayment.paidAmount, 30000); // Sale-time history must not change.
  assert.equal(afterPayment.customerTotalDebt, 100000);
});

test('discounts, zero payments, overpayments and allocation rounding conserve totals', () => {
  for (const [amounts, paid, discount] of [[[60000, 40000], 30000, 10000], [[100000], 0, 0], [[100000], 150000, 0], [[0], 0, 0], [[0.01, 0.02, 0.03], 0.02, 0.01]] as [number[], number, number][]) {
    const a = saleAccounting(amounts, paid, discount);
    assert.ok(Math.abs(a.lines.reduce((s, l) => s + l.revenue, 0) - a.total) < 1e-8);
    assert.ok(Math.abs(a.lines.reduce((s, l) => s + l.paid, 0) - a.paid) < 1e-8);
    assert.ok(a.lines.every(l => l.paid >= 0 && l.debt >= -1e-8));
    assert.ok(a.paid <= a.total);
  }
  assert.equal(saleAccounting([100000], 30000, 10000).remaining, 60000);
});

test('only the same named customer contributes to their balance', () => {
  assert.equal(customerDebtTotal([debt(50000, ' Akromjon '), debt(70000, 'AKROMJON'), debt(30000, 'Rustam'), debt(0)], 'akromjon'), 120000);
  assert.equal(customerDebtTotal([debt(10000, "Do'kon mijozi")], "Do'kon mijozi"), 0);
});

test('same names with different phone numbers remain separate customers', () => {
  const first = { ...debt(50000, 'Ali'), id: 'ali-1', customerPhone: '+998 90 111 11 11' };
  const second = { ...debt(70000, 'Ali'), id: 'ali-2', customerPhone: '+998 90 222 22 22' };
  assert.equal(customerDebtTotal([first, second], 'Ali', first.customerPhone), 50000);
  assert.equal(customerDebtTotal([first, second], 'Ali', second.customerPhone), 70000);
  assert.equal(groupDebtsByCustomer([first, second]).length, 2);
  assert.equal(debtPeriodReport([first, second], [], 0, Date.now()).length, 2);
});

test('legacy reprint uses initial payment, not later payments', () => {
  const row = movement(saleAccounting([100000], 0).lines[0], 'old');
  delete row.paidAmount;
  const d = { ...debt(50000), totalDebt: 100000, paidAmount: 50000, movementId: 'old', paymentHistory: [{ date: '2026-09-30T10:00:00Z', amount: 30000, method: 'naqd' as const }, { date: '2026-10-01T10:00:00Z', amount: 20000, method: 'naqd' as const }] };
  assert.equal(movementPaymentSummary(row, [row], [d]).paidAmount, 30000);
});

test('thermal receipt prints paid amount, new debt and total customer debt, escaping names', () => {
  const r: SaleReceiptData = { receiptNumber: 'TEST', date: '2026-09-30', customerName: '<Akrom>', paymentMethod: 'nasiya', items: [], subtotal: 100000, total: 100000, paidAmount: 30000, isDebt: true, debtRemaining: 70000, previousCustomerDebt: 50000, customerTotalDebt: 120000 };
  const html = thermalReceiptHtml(r, { name: 'Test', address: '', phone: '', accountantName: '' }, true);
  for (const label of ["Hozir to'langan", 'Bu savdodan qarz', 'Eski qarz', 'Umumiy qarzdorlik']) assert.ok(html.includes(label.replaceAll("'", '&#39;')));
  for (const n of [30000, 70000, 50000, 120000]) assert.ok(html.includes(n.toLocaleString('ru-RU')));
  assert.ok(html.includes('&lt;Akrom&gt;'));
});

test('1000 sale with 100 paid leaves 900 debt, and the next receipt prints it as old debt', () => {
  const first = saleAccounting([1000], 100);
  assert.equal(first.paid, 100);
  assert.equal(first.remaining, 900);
  const old = customerDebtTotal([debt(900)], 'Akromjon');
  assert.equal(old, 900);
  const second = saleAccounting([500], 0);
  const r: SaleReceiptData = { receiptNumber: 'T2', date: '2026-09-30', customerName: 'Akromjon', paymentMethod: 'nasiya', items: [], subtotal: 500, total: 500, paidAmount: 0, isDebt: true, debtRemaining: second.remaining, previousCustomerDebt: old, customerTotalDebt: old + second.remaining };
  const html = thermalReceiptHtml(r, { name: 'Test', address: '', phone: '', accountantName: '' }, true);
  for (const label of ['Eski qarz', 'Umumiy qarzdorlik']) assert.ok(html.includes(label));
  assert.ok(html.includes('1' + String.fromCharCode(160) + '400') || html.includes('1 400'));
});

test('overdue days, customer grouping and payment clamping', () => {
  const now = new Date('2026-10-20T12:00:00Z').getTime();
  const a = { ...debt(50000, 'Akromjon'), dueDate: '2026-10-10' };
  const b = { ...debt(30000, ' akromjon '), dueDate: '2026-10-25' };
  const c = { ...debt(70000, 'Rustam'), dueDate: '2026-10-30' };
  const closed = { ...debt(0, 'Akromjon'), status: 'yopildi' as const };
  assert.equal(debtOverdueDays(a, now), 10);
  assert.equal(debtOverdueDays(b, now), 0);
  assert.equal(debtOverdueDays(closed, now), 0);
  const groups = groupDebtsByCustomer([a, b, c, closed], now);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].name, 'Akromjon');
  assert.equal(groups[0].remaining, 80000);
  assert.equal(groups[1].remaining, 70000);
  assert.equal(groups[0].activeCount, 2);
  assert.equal(groups[0].maxOverdueDays, 10);
  assert.equal(groups[0].nearestDue, '2026-10-10');
  assert.equal(clampDebtPayment(a, 999999), 50000);
  assert.equal(clampDebtPayment(a, -5), 0);
  assert.equal(clampDebtPayment(closed, 1000), 0);
});

test('debt period report lists items, date and remaining debt per customer inside the range only', () => {
  const sale = (id: string, name: string, qty: number, batch?: string): StockMovement => ({ ...movement(saleAccounting([10000], 0).lines[0], id), productName: name, quantity: qty, batchSaleId: batch });
  const movements = [sale('m1', 'Kabel', 2, 'b1'), sale('m2', 'Himoya oynasi', 1, 'b1'), sale('m3', 'Quvvatlagich', 1)];
  const rec = (id: string, name: string, createdAt: string, movementId: string, remaining: number, notes?: string): DebtRecord =>
    ({ ...debt(remaining, name), id, createdAt, movementId, totalDebt: 100000, paidAmount: 100000 - remaining, notes });
  const debts = [
    rec('d1', 'Akromjon', '2026-10-02T09:15:00', 'm1', 70000),
    rec('d2', ' akromjon ', '2026-10-04T18:40:00', 'm3', 30000),
    rec('d3', 'Akromjon', '2026-09-20T10:00:00', 'm3', 99000),
    rec('d4', "Do'kon mijozi", '2026-10-03T12:00:00', 'manual-1', 5000, 'Qo\'lda kiritilgan nasiya'),
    { ...rec('paid-off', 'Yopilgan Mijoz', '2026-10-03T13:00:00', 'm3', 0), status: 'yopildi' as const }
  ];
  const from = new Date('2026-10-01T00:00:00').getTime();
  const to = new Date('2026-10-05T23:59:59.999').getTime();
  const report = debtPeriodReport(debts, movements, from, to);

  assert.equal(report.length, 2);
  const akrom = report[0];
  assert.equal(akrom.name, 'Akromjon');
  assert.equal(akrom.rows.length, 2); // d3 is outside the range
  assert.equal(akrom.remaining, 100000);
  assert.equal(akrom.saleTotal, 200000);
  assert.equal(akrom.paid, 100000);
  assert.equal(akrom.returned, 0);
  assert.deepEqual(akrom.rows[0].itemLines, ['Kabel × 2', 'Himoya oynasi × 1']);
  assert.deepEqual(akrom.rows[1].itemLines, ['Quvvatlagich × 1']);
  assert.equal(akrom.rows[0].debt.createdAt, '2026-10-02T09:15:00');
  assert.deepEqual(report[1].rows[0].itemLines, ["Qo'lda kiritilgan nasiya"]);
  assert.ok(report.every(customer => customer.name !== 'Yopilgan Mijoz'));
  assert.equal(debtPeriodReport(debts, movements, to + 1, to + 2).length, 0);
});
test('active customer debt report merges only that customer\'s open debts with items', () => {
  const sale = (id: string, name: string): StockMovement => ({ ...movement(saleAccounting([10000], 0).lines[0], id), productName: name });
  const movements = [sale('m1', 'Kabel'), sale('m2', 'Oyna')];
  const rec = (id: string, name: string, movementId: string, remaining: number, createdAt: string): DebtRecord =>
    ({ ...debt(remaining, name), id, movementId, createdAt });
  const debts = [
    rec('d1', 'Akmal aka', 'm1', 40000, '2026-10-03T10:00:00'),
    rec('d2', ' akmal AKA ', 'm2', 25000, '2026-10-02T09:00:00'),
    rec('d3', 'Akmal aka', 'm2', 0, '2026-09-01T09:00:00'),
    rec('d4', 'Rustam', 'm1', 99000, '2026-10-01T09:00:00')
  ];
  const report = activeCustomerDebtReport(debts, movements, debts[0])!;
  assert.equal(report.rows.length, 2);
  assert.equal(report.remaining, 65000);
  assert.equal(report.rows[0].debt.id, 'd2'); // oldest first
  assert.deepEqual(report.rows[1].itemLines, ['Kabel × 1']);
  assert.equal(activeCustomerDebtReport(debts, movements, debts[2])!.remaining, 65000);
  assert.equal(activeCustomerDebtReport([debts[2]], movements, debts[2]), undefined);
});

test('debt period report separates cash payments from return reductions', () => {
  const row = {
    ...debt(40000, 'Dilshod'),
    id: 'return-split', totalDebt: 100000, paidAmount: 60000,
    paymentHistory: [
      { date: '2026-10-02T10:00:00Z', amount: 40000, method: 'naqd' as const },
      { date: '2026-10-03T10:00:00Z', amount: 20000, method: 'vazvrat' as const }
    ]
  };
  const [report] = debtPeriodReport([row], [], 0, Date.now());
  assert.equal(report.paid, 40000);
  assert.equal(report.returned, 20000);
  assert.equal(report.rows[0].paid, 40000);
  assert.equal(report.rows[0].returned, 20000);
});

test('customerDebtHistory: mijoz nasiyaga olgan tovarlar, to\'lov va qaytarishlar', () => {
  const mv = (o: Partial<StockMovement>): StockMovement => ({
    id: 'x', type: 'chiqim', productId: 'p', productName: 'Tovar', category: 'c', quantity: 1, unitCost: 0, unitPrice: 0,
    totalCost: 0, totalRevenue: 0, profit: 0, timestamp: '2026-11-01T10:00:00Z', counterparty: 'Ali', ...o
  } as StockMovement);
  const movements = [
    mv({ id: 'm1', batchSaleId: 'b1', productName: 'Ekran A10', quantity: 2, unitPrice: 150000, totalRevenue: 300000 }),
    mv({ id: 'm2', batchSaleId: 'b1', productName: 'Kabel', quantity: 1, unitPrice: 20000, totalRevenue: 20000 }),
    mv({ id: 'r1', type: 'vazvrat', originalMovementId: 'm1', quantity: 1, productName: 'Ekran A10' }),
    mv({ id: 'other', productName: 'Boshqa mijoz tovari', quantity: 5 })
  ];
  const debts: DebtRecord[] = [
    { id: 'd1', movementId: 'm1', customerName: 'Ali usta', customerPhone: '+998 90 111 22 33', totalDebt: 320000, paidAmount: 250000,
      remainingAmount: 70000, dueDate: '2026-11-15', createdAt: '2026-11-01T10:00:00Z', status: 'qisman_tolandi',
      paymentHistory: [{ date: '2026-11-03', amount: 100000, method: 'naqd' }, { date: '2026-11-04', amount: 150000, method: 'vazvrat' }] },
    { id: 'd2', customerName: 'ali usta', customerPhone: '901112233', totalDebt: 50000, paidAmount: 0, remainingAmount: 50000,
      dueDate: '2026-11-20', createdAt: '2026-11-05T10:00:00Z', status: 'faol', notes: '1 ta oyna (qo\'lda)' },
    { id: 'd3', customerName: 'Vali', customerPhone: '+998 93 000 00 00', totalDebt: 10000, paidAmount: 0, remainingAmount: 10000,
      dueDate: '2026-11-20', createdAt: '2026-11-06T10:00:00Z', status: 'faol' }
  ];
  const h = customerDebtHistory(debts, movements, 'Ali usta', '+998 90 111 22 33');
  assert.equal(h.debts.length, 2);
  assert.equal(h.debts[0].debt.id, 'd2'); // yangisi birinchi
  assert.equal(h.debts[0].items.length, 0);
  assert.equal(h.debts[0].note, "1 ta oyna (qo'lda)");
  const first = h.debts[1];
  assert.deepEqual(first.items.map(i => [i.name, i.quantity, i.returnedQty]), [['Ekran A10', 2, 1], ['Kabel', 1, 0]]);
  assert.equal(first.payments.length, 2);
  assert.deepEqual(h.totals.UZS, { taken: 370000, paid: 100000, returned: 150000, remaining: 120000 });
});

test('planCustomerPayment: eski nasiyadan boshlab taqsimlaydi, ortig\'ini qabul qilmaydi', () => {
  const base = { totalDebt: 0, paidAmount: 0, dueDate: '2026-12-01', status: 'faol' as const };
  const debts: DebtRecord[] = [
    { ...base, id: 'new', customerName: 'Ali', customerPhone: '+998901112233', totalDebt: 50000, remainingAmount: 50000, createdAt: '2026-11-10T00:00:00Z' },
    { ...base, id: 'old', customerName: 'ali ', customerPhone: '90 111 22 33', totalDebt: 80000, remainingAmount: 30000, paidAmount: 50000, status: 'qisman_tolandi', createdAt: '2026-11-01T00:00:00Z' },
    { ...base, id: 'usd', customerName: 'Ali', customerPhone: '+998901112233', currency: 'USD', totalDebt: 10, remainingAmount: 10, createdAt: '2026-10-01T00:00:00Z' },
    { ...base, id: 'closed', customerName: 'Ali', customerPhone: '+998901112233', totalDebt: 5000, remainingAmount: 0, paidAmount: 5000, status: 'yopildi', createdAt: '2026-09-01T00:00:00Z' },
    { ...base, id: 'other', customerName: 'Vali', customerPhone: '+998930000000', totalDebt: 9000, remainingAmount: 9000, createdAt: '2026-08-01T00:00:00Z' }
  ];
  const p = customerPlan(debts, 40000);
  assert.deepEqual(p.allocations.map(a => [a.debtId, a.amount]), [['old', 30000], ['new', 10000]]);
  assert.equal(p.applied, 40000); assert.equal(p.leftover, 0); assert.equal(p.totalRemaining, 80000);
  const over = customerPlan(debts, 100000);
  assert.equal(over.applied, 80000); assert.equal(over.leftover, 20000);
  function customerPlan(d: DebtRecord[], amount: number) { return planCustomerPayment(d, 'Ali', '+998 90 111 22 33', 'UZS', amount); }

  const paid = applyDebtPayment(debts[1], 30000, 'click_payme', '2026-11-13T10:00:00Z', { id: 'u1', name: 'Akmal' });
  assert.equal(paid.accepted, 30000);
  assert.equal(paid.debt.status, 'yopildi');
  assert.equal(paid.debt.remainingAmount, 0);
  assert.equal(paid.debt.paymentHistory?.at(-1)?.employeeName, 'Akmal');
  assert.equal(debts[1].remainingAmount, 30000); // asl yozuv o'zgarmaydi
});

test('editDebt va cancelDebt: tarix saqlanadi, savdo nasiyasi summasi himoyalangan', () => {
  const d: DebtRecord = { id: 'd', customerName: 'Ali', customerPhone: '', totalDebt: 100000, paidAmount: 30000, remainingAmount: 70000,
    dueDate: '2026-11-20', createdAt: '2026-11-01T00:00:00Z', status: 'qisman_tolandi' };
  const e = editDebt(d, { customerName: 'Ali usta', totalDebt: 80000 }, 'Rahbar', '2026-11-13T00:00:00Z', true);
  assert.equal(e.customerName, 'Ali usta'); assert.equal(e.remainingAmount, 50000);
  assert.equal(e.auditLog?.length, 1); assert.match(e.auditLog![0].details, /Summa: 100000 → 80000/);
  assert.throws(() => editDebt(d, { totalDebt: 20000 }, 'R', 'x', true), /to'langan/);
  assert.throws(() => editDebt(d, { totalDebt: 90000 }, 'R', 'x', false), /vazvrat/);
  assert.equal(editDebt(d, { notes: undefined }, 'R', 'x', true), d);
  assert.throws(() => cancelDebt(d, ' ', 'R', 'x'), /sabab/i);
  const c = cancelDebt(d, 'Xato yozilgan', 'Rahbar', '2026-11-13T00:00:00Z');
  assert.equal(c.status, 'yopildi'); assert.equal(c.remainingAmount, 0); assert.ok(c.cancelledAt);
  const h = customerDebtHistory([c], [], 'Ali', '');
  assert.deepEqual(h.totals.UZS, { taken: 0, paid: 0, returned: 0, remaining: 0 });
});

test('different customers sharing a stale phone keep separate debt totals and statements', () => {
  const a = { ...debt(12000, 'ALI'), customerPhone: '+998901234567' };
  const b = { ...debt(18000, 'VALI'), customerPhone: '+998901234567' };
  assert.equal(customerDebtTotal([a,b], 'ALI', a.customerPhone), 12000);
  assert.equal(groupDebtsByCustomer([a,b]).length, 2);
  assert.equal(activeCustomerDebtReport([a,b], [], a)?.remaining, 12000);
});

test('receipt old debt ignores a cancelled debt even if its balance was revived', () => {
  const debts: any[] = [
    { id: 'c', customerName: 'UMIDJON 888', customerPhone: '+998 911690001', totalDebt: 250000, paidAmount: 0, remainingAmount: 250000, status: 'faol', cancelledAt: '2026-11-14T10:11:00Z', createdAt: '2026-11-14' },
    { id: 'o', customerName: 'UMIDJON 888', customerPhone: '+998 911690001', totalDebt: 100000, paidAmount: 0, remainingAmount: 100000, status: 'faol', createdAt: '2026-12-18' },
  ];
  assert.equal(customerDebtTotal(debts, 'UMIDJON 888', '+998 911690001'), 100000);
});
