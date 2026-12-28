import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import type { CustomerProfile, Currency, DebtRecord, StockMovement, StoreSettings } from '../src/types';
import { buildCustomerStatement, debtCustomerGroups, statementLines, statementOpening, type CustomerStatement } from '../src/utils/customerStatement';
import { createCustomerStatementPdf } from '../src/utils/customerStatementPdf';
import { sanitizeText } from '../src/utils/pdfGenerator';
import { displayDay, formatSom } from '../src/utils/debtStatementReceipt';
import { tashkentDate } from './expenseLogic';

const DAY = 86400000;

/** Haftalik hisob davri: yakshanba kesimidan oldingi 7 kun (dushanba — yakshanba), YYYY-MM-DD. */
export function weekRange(cutoff: number) {
  return { from: tashkentDate(new Date(cutoff - 6 * DAY)), to: tashkentDate(new Date(cutoff)) };
}

/** Davrda xarid/to'lov bo'lgan yoki hozir qarzi (haqqi) bor — hisobni yuborishga arziydi. */
export function statementMatters(s: CustomerStatement) {
  return s.days.length > 0 || s.payments.length > 0 || s.returns.length > 0 || s.currentDebt > 0 || s.credit > 0;
}

const pdfBuffer = (doc: jsPDF) => Buffer.from(doc.output('arraybuffer'));

/** Mijozga: haftalik hisob PDF (so'm va dollar hisoblari alohida sahifada). Yuboriladigan narsa bo'lmasa null. */
export function customerWeeklyPdf(
  customer: CustomerProfile, debts: DebtRecord[], movements: StockMovement[], store: StoreSettings, cutoff: number
): { data: Buffer; caption: string; fileName: string } | null {
  const { from, to } = weekRange(cutoff);
  const statements = (['UZS', 'USD'] as Currency[])
    .map((currency) => buildCustomerStatement(debts, movements, customer.name, customer.phone, currency, from, to))
    .filter(statementMatters);
  if (!statements.length) return null;
  let doc: jsPDF | undefined;
  for (const s of statements) doc = createCustomerStatementPdf(s, store, doc);
  const caption = [
    'MOBILE PARTS — Haftalik nasiya hisobi',
    customer.name,
    `${displayDay(from)} - ${displayDay(tashkentDate(new Date(cutoff)))}`,
    ...statements.map((s) => s.currentDebt > 0
      ? `Jami qolgan qarz: ${formatSom(s.currentDebt, s.currency)}`
      : s.credit > 0 ? `Haqqingiz: ${formatSom(s.credit, s.currency)}` : "Qarzingiz yo'q"),
    'Batafsil — PDF faylda.'
  ].join('\n');
  const safe = customer.name.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'mijoz';
  return { data: pdfBuffer(doc!), caption, fileName: `Hisob_${safe}_${from}.pdf` };
}

const safeName = (name: string) => name.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'mijoz';

export interface OwnerWeeklyFile {
  /** Qayta urinishda takror yubormaslik uchun barqaror kalit. */
  key: string;
  name: string;
  fileName: string;
  caption: string;
  /** PDF faqat yuborish paytida yasaladi (xotira tejaladi). */
  render: () => Buffer;
}

/**
 * Rahbarga: har bir nasiya mijozining hisobi alohida PDF (fayl nomida mijoz ismi) va bitta qisqa
 * umumiy xabar. Qarzi kattasi birinchi. Haftada harakat qilmagan va qarzi yo'q mijoz kirmaydi.
 */
export function ownerWeeklyFiles(
  debts: DebtRecord[], movements: StockMovement[], store: StoreSettings, cutoff: number
): { summary: string; files: OwnerWeeklyFile[] } {
  const { from, to } = weekRange(cutoff);
  const statements = debtCustomerGroups(debts)
    .map((g) => ({ key: g.key, s: buildCustomerStatement(debts, movements, g.name, g.phone, g.currency, from, to) }))
    .filter(({ s }) => statementMatters(s))
    .sort((a, b) => (b.s.currency === 'UZS' ? 1 : 0) - (a.s.currency === 'UZS' ? 1 : 0) || b.s.currentDebt - a.s.currentDebt);

  const totals = new Map<Currency, { buy: number; pay: number; debt: number }>();
  const files = statements.map(({ key, s }) => {
    const lines = statementLines(s);
    const buy = lines.filter((l) => l.kind === 'sale' || l.kind === 'note').reduce((t, l) => t + (l.debt || 0), 0);
    const pay = lines.filter((l) => l.kind === 'pay' || l.kind === 'ret').reduce((t, l) => t + (l.pay || 0), 0);
    const t = totals.get(s.currency) || { buy: 0, pay: 0, debt: 0 };
    t.buy += buy; t.pay += pay; t.debt += s.currentDebt;
    totals.set(s.currency, t);
    const phone = s.phone && s.phone.replace(/\D/g, '').length > 3 ? s.phone : '';
    const caption = [
      `${s.name}${phone ? ` · ${phone}` : ''}`,
      `${displayDay(from)} - ${displayDay(to)}`,
      ...(buy ? [`Haftada oldi: ${formatSom(buy, s.currency)}`] : []),
      ...(pay ? [`Haftada to'ladi: ${formatSom(pay, s.currency)}`] : []),
      s.currentDebt > 0 ? `Hozirgi qarzi: ${formatSom(s.currentDebt, s.currency)}`
        : s.credit > 0 ? `Haqqi bor: ${formatSom(s.credit, s.currency)}` : "Qarzi yo'q"
    ].join('\n');
    return {
      key, name: s.name, caption,
      fileName: `${safeName(s.name)}${s.currency === 'USD' ? '_USD' : ''}_${from}.pdf`,
      render: () => pdfBuffer(createCustomerStatementPdf(s, store))
    };
  });

  const uzs = totals.get('UZS');
  const usd = totals.get('USD');
  const summary = [
    `MOBILE PARTS — haftalik nasiya hisoboti`,
    `${displayDay(from)} - ${displayDay(to)}`,
    `Mijozlar: ${files.length} ta (har biri alohida PDF)`,
    ...(uzs ? [`Haftada nasiyaga: ${formatSom(uzs.buy, 'UZS')}`, `Haftada to'landi: ${formatSom(uzs.pay, 'UZS')}`, `Jami qarz: ${formatSom(uzs.debt, 'UZS')}`] : []),
    ...(usd ? [`Dollar: jami qarz ${formatSom(usd.debt, 'USD')}`] : []),
    files.length ? "Fayllar qarzi kattasidan boshlab keladi. Bu fayllarni boshqalarga yubormang." : "Bu haftada nasiya harakati yo'q va qarzdor mijoz yo'q."
  ].join('\n');
  return { summary, files };
}
