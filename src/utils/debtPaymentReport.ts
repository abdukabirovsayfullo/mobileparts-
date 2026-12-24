import type { Currency, DebtRecord, StockMovement } from '../types';
import { currencyOf, roundMoney } from './money';
import { customerResolver } from './saleAccounting';
import { tashkentDate } from '../../server/expenseLogic';

/** Bir to'lovning nasiyalar bo'yicha taqsimlangan qismlari shu oraliqda yoziladi (server har qismga alohida vaqt qo'yadi). */
const SAME_PAYMENT_MS = 5000;
/** Bir mijozdan bir xil summa shu vaqt ichida yana yozilsa — ikki marta kiritilgan bo'lishi mumkin. */
const DUPLICATE_WINDOW_MS = 15 * 60 * 1000;

export interface PaymentPart {
  debtId: string;
  /** Chek raqami yoki qo'lda yozilgan nasiya izohi. */
  label: string;
  amount: number;
  /** Shu to'lovdan keyin aynan shu nasiyada qolgan qarz. */
  remainingAfter: number;
}

export interface PaymentEvent {
  id: string;
  customerKey: string;
  name: string;
  phone: string;
  currency: Currency;
  date: string;
  /** Kunlik jami uchun: naqd va Click alohida (aralash to'lovda ikkalasi ham). */
  byMethod: { naqd: number; click_payme: number };
  amount: number;
  /** Xarid paytida berilgan pul (nasiyali savdoning boshlang'ich to'lovi). */
  atSale: boolean;
  /** To'lovdan oldingi umumiy qarz (manfiy — mijozning haqqi bor edi). */
  before: number;
  /** To'lovdan keyingi umumiy qarz (manfiy — mijozning haqqi qoldi). */
  after: number;
  employees: string[];
  parts: PaymentPart[];
  /** Shu mijozdan bir xil summa yaqin vaqtda yana yozilgan to'lovning id si. */
  duplicateOf?: string;
}

const time = (iso: string) => new Date(iso).getTime();
const isSaleDebt = (d: DebtRecord) => d.kind !== 'avans' && !!d.movementId && !d.movementId.startsWith('manual-');

function labelOf(d: DebtRecord, movements: StockMovement[]): string {
  if (d.kind === 'avans') return "Ortiqcha to'lov — mijoz haqqi";
  const sale = movements.find(m => m.id === d.movementId);
  if (sale?.receiptNumber) return `Chek ${sale.receiptNumber}`;
  const receipt = d.notes?.match(/Chek raqami:\s*([^\s.]+)/)?.[1];
  if (receipt) return `Chek ${receipt}`;
  return d.notes?.trim() || "Qo'lda yozilgan nasiya";
}

/**
 * Mijozning shu paytdagi umumiy qarzi: nasiyalar − to'lovlar − qaytarishlar − haqqi.
 * `createdUntil` gacha yozilgan nasiyalar, `paidBefore` dan oldingi to'lovlar hisobga olinadi.
 * Avans to'lovi (haqqi nasiyaga o'tkazilgani) umumiy holatni o'zgartirmaydi, shuning uchun tashlab ketiladi.
 */
function balanceAt(own: DebtRecord[], createdUntil: number, paidBefore: number, c: Currency): number {
  let total = 0;
  for (const d of own) {
    const created = time(d.createdAt);
    if (d.kind === 'avans') {
      if (created < paidBefore) total -= d.totalDebt;
      continue;
    }
    if (created > createdUntil) continue;
    total += d.totalDebt;
    for (const p of d.paymentHistory || []) {
      if (p.method !== 'avans' && time(p.date) < paidBefore) total -= p.amount;
    }
  }
  return roundMoney(total, c);
}

function remainingOn(d: DebtRecord, until: number, c: Currency): number {
  if (d.kind === 'avans') return 0;
  const paid = (d.paymentHistory || []).filter(p => time(p.date) <= until).reduce((s, p) => s + p.amount, 0);
  return Math.max(0, roundMoney(d.totalDebt - paid, c));
}

/**
 * Pul bilan qilingan nasiya to'lovlari: har biri uchun to'lovdan oldingi va keyingi umumiy qarz.
 * Bitta to'lov bir nechta nasiyaga taqsimlangan bo'lsa ham bitta qator bo'ladi.
 * Tovar qaytarish va haqqini nasiyaga o'tkazish pul to'lovi emas — ro'yxatga kirmaydi.
 */
export function debtPaymentEvents(debts: DebtRecord[], movements: StockMovement[], include: (date: string) => boolean): PaymentEvent[] {
  const live = debts.filter(d => !d.cancelledAt);
  const keyOf = customerResolver(live);
  const byCustomer = new Map<string, DebtRecord[]>();
  const keyFor = (d: DebtRecord) => `${keyOf(d.customerName, d.customerPhone)}|${currencyOf(d)}`;
  for (const d of live) {
    const k = keyFor(d);
    byCustomer.set(k, [...(byCustomer.get(k) || []), d]);
  }

  type Raw = { d: DebtRecord; p: NonNullable<DebtRecord['paymentHistory']>[number]; at: number; atSale: boolean };
  const raw: Raw[] = [];
  for (const d of live) {
    for (const p of d.paymentHistory || []) {
      if (p.method === 'vazvrat' || p.method === 'avans' || !(p.amount > 0) || !include(p.date)) continue;
      raw.push({ d, p, at: time(p.date), atSale: isSaleDebt(d) && p.date === d.createdAt });
    }
  }
  raw.sort((a, b) => a.at - b.at);

  const groups: { key: string; start: number; end: number; atSale: boolean; items: Raw[] }[] = [];
  const open = new Map<string, (typeof groups)[number]>();
  for (const r of raw) {
    const key = keyFor(r.d);
    const g = open.get(key);
    if (g && g.atSale === r.atSale && r.at - g.start <= SAME_PAYMENT_MS) {
      g.items.push(r);
      g.end = r.at;
      continue;
    }
    const fresh = { key, start: r.at, end: r.at, atSale: r.atSale, items: [r] };
    groups.push(fresh);
    open.set(key, fresh);
  }

  const events = groups.map((g, index): PaymentEvent => {
    const own = byCustomer.get(g.key) || [];
    const first = g.items[0].d;
    const c = currencyOf(first);
    const withPhone = own.find(d => d.customerPhone && d.customerPhone.replace(/\D/g, '').length >= 9);
    const amount = roundMoney(g.items.reduce((s, r) => s + r.p.amount, 0), c);
    const before = balanceAt(own, g.end, g.start, c);
    const byMethod = { naqd: 0, click_payme: 0 };
    for (const r of g.items) byMethod[r.p.method === 'click_payme' ? 'click_payme' : 'naqd'] += r.p.amount;
    const partMap = new Map<string, PaymentPart>();
    for (const r of g.items) {
      const part = partMap.get(r.d.id) || { debtId: r.d.id, label: labelOf(r.d, movements), amount: 0, remainingAfter: remainingOn(r.d, g.end, c) };
      part.amount = roundMoney(part.amount + r.p.amount, c);
      partMap.set(r.d.id, part);
    }
    return {
      id: `${g.key}@${g.start}#${index}`,
      customerKey: g.key,
      name: first.customerName.trim(),
      phone: withPhone?.customerPhone || first.customerPhone || '',
      currency: c,
      date: g.items[0].p.date,
      byMethod: { naqd: roundMoney(byMethod.naqd, c), click_payme: roundMoney(byMethod.click_payme, c) },
      amount,
      atSale: g.atSale,
      before,
      after: roundMoney(before - amount, c),
      employees: [...new Set(g.items.map(r => r.p.employeeName).filter((n): n is string => !!n))],
      parts: [...partMap.values()]
    };
  });

  // Ikki marta kiritilgan bo'lishi mumkin: bitta mijoz, bir xil summa, yaqin vaqt.
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.atSale) continue;
    const twin = events.slice(0, i).reverse().find(o => !o.atSale && o.customerKey === e.customerKey && o.amount === e.amount && time(e.date) - time(o.date) <= DUPLICATE_WINDOW_MS);
    if (twin) e.duplicateOf = twin.id;
  }
  return events.sort((a, b) => b.date.localeCompare(a.date));
}

export interface DailyDebtPaymentReport {
  events: PaymentEvent[];
  totals: Record<Currency, { naqd: number; click_payme: number; total: number; customers: number; closed: number; credit: number }>;
  duplicates: number;
}

/** Bitta kunning (Toshkent vaqti) nasiya to'lovlari hisoboti. */
export function dailyDebtPaymentReport(debts: DebtRecord[], movements: StockMovement[], date: string): DailyDebtPaymentReport {
  const events = debtPaymentEvents(debts, movements, d => tashkentDate(d) === date);
  const empty = () => ({ naqd: 0, click_payme: 0, total: 0, customers: 0, closed: 0, credit: 0 });
  const totals: DailyDebtPaymentReport['totals'] = { UZS: empty(), USD: empty() };
  for (const c of ['UZS', 'USD'] as const) {
    const list = events.filter(e => e.currency === c);
    const t = totals[c];
    for (const e of list) {
      t.naqd += e.byMethod.naqd;
      t.click_payme += e.byMethod.click_payme;
      t.total += e.amount;
    }
    t.naqd = roundMoney(t.naqd, c); t.click_payme = roundMoney(t.click_payme, c); t.total = roundMoney(t.total, c);
    // Kun oxiridagi holat: har bir mijozning shu kungi oxirgi to'lovidan keyin.
    const last = new Map<string, PaymentEvent>();
    for (const e of [...list].reverse()) last.set(e.customerKey, e);
    t.customers = last.size;
    t.closed = [...last.values()].filter(e => e.after <= 0 && e.before > 0).length;
    t.credit = roundMoney([...last.values()].filter(e => e.after < 0).reduce((s, e) => s - e.after, 0), c);
  }
  return { events, totals, duplicates: events.filter(e => e.duplicateOf).length };
}

/** Kunlik nasiya to'lovlari: 80 mm termal printer uchun qisqa hisobot. */
export function dailyDebtPaymentReceiptHtml(report: DailyDebtPaymentReport, date: string, storeName: string, fmt: (v: number, c: Currency) => string): string {
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
  const hm = (iso: string) => new Date(iso).toLocaleTimeString('uz-UZ', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' });
  const debtText = (v: number, c: Currency) => v < 0 ? `haqqi ${fmt(-v, c)}` : v === 0 ? '0' : fmt(v, c);
  const rows = [...report.events].reverse().map(e => `
    <div class="part"><div class="summary bold"><span>${esc(hm(e.date))} ${esc(e.name)}</span><span>${esc(fmt(e.amount, e.currency))}</span></div>
    <div class="summary item"><span>Oldin: ${esc(debtText(e.before, e.currency))}</span><span>Keyin: ${esc(debtText(e.after, e.currency))}</span></div>
    ${e.duplicateOf ? '<div class="item bold">! Ikki marta yozilgan bo\'lishi mumkin</div>' : ''}</div>`).join('');
  const totals = (['UZS', 'USD'] as const).filter(c => report.totals[c].total > 0).map(c => {
    const t = report.totals[c];
    return `<div class="summary"><span>Naqd</span><span>${esc(fmt(t.naqd, c))}</span></div>
      <div class="summary"><span>Click / Payme</span><span>${esc(fmt(t.click_payme, c))}</span></div>
      <div class="summary grand"><span>JAMI</span><span>${esc(fmt(t.total, c))}</span></div>`;
  }).join('');
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>Nasiya to'lovlari ${esc(date)}</title><style>
    @page { size: 80mm 200mm; margin: 0; } html, body { margin: 0; padding: 0; background: white; color: black; }
    #thermal-receipt { box-sizing: border-box; width: 80mm; padding: 2mm 4mm 3mm; font: 9pt/1.25 Arial, sans-serif; }
    .title { text-align: center; font-weight: 700; font-size: 11pt; margin: 1mm 0; } .summary { display: flex; justify-content: space-between; gap: 2mm; }
    .part { padding: .8mm 0; border-bottom: 1px dotted #555; } .item { font-size: 8.5pt; } .bold { font-weight: 700; }
    .grand { margin-top: 1mm; font-size: 11pt; font-weight: 700; border-top: 1px dashed black; padding-top: 1mm; }
  </style></head><body><div id="thermal-receipt">
    <div class="title">${esc(storeName)}</div><div class="title">NASIYA TO'LOVLARI</div><div class="title">${esc(date.split('-').reverse().join('.'))}</div>
    ${rows || '<div>To\'lov yozilmagan.</div>'}${totals}
  </div></body></html>`;
}
