import type { Currency, DebtRecord, StockMovement } from '../types';
import { customerCreditBalance, customerDebtHistory, customerResolver, mergeLedgerPayments, LedgerPayment } from './saleAccounting';
import { currencyOf, roundMoney } from './money';
import { tashkentDate } from '../../server/expenseLogic';

export interface StatementItem { name: string; quantity: number; unitPrice: number; total: number; returnedQty: number }
export interface StatementDay {
  /** YYYY-MM-DD (Toshkent) */
  day: string;
  purchases: { time: string; items: StatementItem[]; note?: string; amount: number }[];
  total: number;
}

export interface CustomerStatement {
  name: string;
  phone: string;
  currency: Currency;
  from: string;
  to: string;
  days: StatementDay[];
  /** Davrdagi pul to'lovlari (qaytarishlarsiz), eng yangisi birinchi. */
  payments: LedgerPayment[];
  /** Davrdagi tovar qaytarishlar (qarzdan ayrilgan). */
  returns: LedgerPayment[];
  period: { purchases: number; payments: number; returns: number };
  /** Hozirgi umumiy qarz (davrdan qat'i nazar). */
  currentDebt: number;
  /** Mijozning ishlatilmagan haqqi (qarzidan ortiq to'lagani), keyingi nasiyadan ayriladi. */
  credit: number;
}

const inRange = (iso: string, from: string, to: string) => {
  const d = tashkentDate(iso);
  return (!from || d >= from) && (!to || d <= to);
};

/**
 * Mijoz hisobi: tanlangan davrda nima olgani (kun bo'yicha), to'lovlari va hozirgi umumiy qarz.
 * Xaridlar "yopilgan/qarz" deb belgilanmaydi — to'lov mijozning umumiy qarzidan ayriladi.
 */
export function buildCustomerStatement(
  debts: DebtRecord[], movements: StockMovement[], name: string, phone: string | undefined, currency: Currency, from = '', to = ''
): CustomerStatement {
  const history = customerDebtHistory(debts, movements, name, phone);
  const rows = history.debts.filter((r) => !r.debt.cancelledAt && currencyOf(r.debt) === currency);
  const byDay = new Map<string, StatementDay>();
  for (const r of rows) {
    if (!inRange(r.debt.createdAt, from, to)) continue;
    const day = tashkentDate(r.debt.createdAt);
    const entry = byDay.get(day) || { day, purchases: [], total: 0 };
    entry.purchases.push({
      time: r.debt.createdAt,
      items: r.items.map((i) => ({ name: i.name, quantity: i.quantity, unitPrice: i.unitPrice, total: i.total, returnedQty: i.returnedQty })),
      note: r.items.length ? undefined : r.note || "Qo'lda yozilgan nasiya",
      amount: r.debt.totalDebt
    });
    entry.total = roundMoney(entry.total + r.debt.totalDebt, currency);
    byDay.set(day, entry);
  }
  const days = Array.from(byDay.values())
    .map((d) => ({ ...d, purchases: d.purchases.sort((a, b) => a.time.localeCompare(b.time)) }))
    .sort((a, b) => a.day.localeCompare(b.day));

  const allPayments = rows.flatMap((r) => r.payments).filter((p) => inRange(p.date, from, to));
  const payments = mergeLedgerPayments(allPayments.filter((p) => p.method !== 'vazvrat'));
  const returns = mergeLedgerPayments(allPayments.filter((p) => p.method === 'vazvrat'));
  const sum = (list: { amount: number }[]) => roundMoney(list.reduce((s, x) => s + x.amount, 0), currency);
  const currentDebt = roundMoney(
    rows.filter((r) => r.debt.status !== 'yopildi').reduce((s, r) => s + Math.max(0, r.debt.remainingAmount), 0),
    currency
  );
  return {
    name: history.name,
    phone: history.phone,
    currency,
    from,
    to,
    days,
    payments,
    returns,
    period: { purchases: sum(days.map((d) => ({ amount: d.total }))), payments: sum(payments), returns: sum(returns) },
    currentDebt,
    credit: customerCreditBalance(debts, name, phone, currency)
  };
}

/** "1C" uslubidagi qator: sotuv (tovarlari bilan), qo'lda nasiya, to'lov yoki qaytarish — vaqt tartibida. */
export interface StatementLine {
  time: string;
  kind: 'open' | 'sale' | 'note' | 'pay' | 'ret';
  items: StatementItem[];
  note?: string;
  method?: string;
  employeeName?: string;
  /** To'lov ustuni (to'lov yoki qaytarish). */
  pay?: number;
  /** Qarz ustuni (nasiyaga olingan summa). */
  debt?: number;
}

/**
 * Davr boshidagi qarz (1C dagi "boshlang'ich qoldiq"): hozirgi qarz − davrdagi nasiyalar + davrdagi to'lovlar.
 * Faqat davr bugungacha davom etsa hisoblanadi (aks holda "hozirgi qarz" davr oxiriga mos kelmaydi).
 * Musbat — qarz, manfiy — mijozning haqqi.
 */
export function statementOpening(s: CustomerStatement, today = tashkentDate()): number | null {
  if (!s.from || (s.to && s.to < today)) return null;
  const net = s.currentDebt - s.credit;
  return roundMoney(net - s.period.purchases + s.period.payments + s.period.returns, s.currency);
}

/** PDF va ekran uchun bitta jadval: eng eskisi birinchi; bir vaqtda sotuv to'lovdan oldin. */
export function statementLines(s: CustomerStatement, today = tashkentDate()): StatementLine[] {
  const lines: StatementLine[] = [];
  const opening = statementOpening(s, today);
  if (opening) {
    lines.push({ time: `${s.from}T00:00:00+05:00`, kind: 'open', items: [], ...(opening > 0 ? { debt: opening } : { pay: -opening }) });
  }
  for (const day of s.days) {
    for (const p of day.purchases) {
      lines.push(p.items.length
        ? { time: p.time, kind: 'sale', items: p.items, debt: p.amount }
        : { time: p.time, kind: 'note', items: [], note: p.note || "Qo'lda yozilgan nasiya", debt: p.amount });
    }
  }
  for (const p of s.payments) lines.push({ time: p.date, kind: 'pay', items: [], method: p.method, employeeName: p.employeeName, pay: p.amount });
  for (const p of s.returns) lines.push({ time: p.date, kind: 'ret', items: [], method: p.method, employeeName: p.employeeName, pay: p.amount });
  const rank = (l: StatementLine) => (l.kind === 'open' ? -1 : l.kind === 'sale' || l.kind === 'note' ? 0 : 1);
  return lines.sort((a, b) => a.time.localeCompare(b.time) || rank(a) - rank(b));
}

/** Nasiya mijozlari (ekrandagi "Mijoz tarixi" ro'yxati bilan bir xil guruhlash). */
export function debtCustomerGroups(debts: DebtRecord[]) {
  const live = debts.filter((d) => !d.cancelledAt);
  const keyOf = customerResolver(live);
  const map = new Map<string, DebtRecord[]>();
  for (const d of live) {
    const name = d.customerName.trim().toLowerCase();
    const anonymous = !name || name.includes('mijozi');
    const key = `${keyOf(d.customerName, d.customerPhone)}|${currencyOf(d)}${anonymous ? `|${d.id}` : ''}`;
    map.set(key, [...(map.get(key) || []), d]);
  }
  return [...map].map(([key, items]) => {
    const sorted = items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const withPhone = sorted.find((d) => d.customerPhone.replace(/\D/g, '').length >= 9);
    return {
      key,
      name: sorted[0].customerName,
      phone: withPhone?.customerPhone || sorted[0].customerPhone || '',
      currency: currencyOf(sorted[0]),
      count: sorted.length,
      remaining: sorted.filter((d) => d.status !== 'yopildi').reduce((s, d) => s + Math.max(0, d.remainingAmount), 0)
    };
  }).sort((a, b) => b.remaining - a.remaining);
}
