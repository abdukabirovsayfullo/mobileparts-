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

/**
 * Rahbarga: barcha nasiya mijozlari bitta PDF da. 1-sahifa — umumiy jadval (haftalik xarid, to'lov, qarz),
 * keyin har bir mijozning hisobi alohida sahifada (qarzi kattasi birinchi).
 */
export function ownerWeeklyPdf(
  debts: DebtRecord[], movements: StockMovement[], store: StoreSettings, cutoff: number
): { data: Buffer; caption: string; fileName: string; customers: number } {
  const { from, to } = weekRange(cutoff);
  const statements = debtCustomerGroups(debts)
    .map((g) => buildCustomerStatement(debts, movements, g.name, g.phone, g.currency, from, to))
    .filter(statementMatters)
    .sort((a, b) => (b.currency === 'UZS' ? 1 : 0) - (a.currency === 'UZS' ? 1 : 0) || b.currentDebt - a.currentDebt);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFillColor(24, 24, 27);
  doc.rect(14, 12, 182, 18, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(sanitizeText(`${store.name.toUpperCase()} — HAFTALIK NASIYA HISOBOTI`), 20, 23);
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Davr: ${displayDay(from)} - ${displayDay(to)}   ·   Mijozlar: ${statements.length} ta`, 14, 38);

  const totals = new Map<Currency, { buy: number; pay: number; debt: number }>();
  const body = statements.map((s) => {
    const lines = statementLines(s);
    const buy = lines.filter((l) => l.kind === 'sale' || l.kind === 'note').reduce((t, l) => t + (l.debt || 0), 0);
    const pay = lines.filter((l) => l.kind === 'pay' || l.kind === 'ret').reduce((t, l) => t + (l.pay || 0), 0);
    const opening = statementOpening(s) ?? 0;
    const t = totals.get(s.currency) || { buy: 0, pay: 0, debt: 0 };
    t.buy += buy; t.pay += pay; t.debt += s.currentDebt;
    totals.set(s.currency, t);
    const som = (v: number) => (v ? formatSom(v, s.currency) : '-');
    return [
      sanitizeText(`${s.name}${s.phone && s.phone.replace(/\D/g, '').length > 3 ? `\n${s.phone}` : ''}`),
      opening > 0 ? formatSom(opening, s.currency) : opening < 0 ? `haqqi ${formatSom(-opening, s.currency)}` : '-',
      som(buy), som(pay),
      s.currentDebt > 0 ? formatSom(s.currentDebt, s.currency) : s.credit > 0 ? `haqqi ${formatSom(s.credit, s.currency)}` : "yo'q"
    ];
  });
  autoTable(doc, {
    startY: 43,
    head: [['Mijoz', 'Avvalgi qarz', 'Haftada oldi', "Haftada to'ladi", 'Hozirgi qarzi']],
    body: body.length ? body : [[{ content: "Bu haftada nasiya harakati yo'q va qarzdor mijoz yo'q", colSpan: 5, styles: { halign: 'center' } }]],
    foot: [...totals].map(([currency, t]) => [
      currency === 'USD' ? 'Jami (dollar)' : 'Jami', '', formatSom(t.buy, currency), formatSom(t.pay, currency), formatSom(t.debt, currency)
    ]),
    showFoot: 'lastPage',
    margin: { left: 14, right: 14 },
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 2, valign: 'top', textColor: [17, 17, 17], lineColor: [156, 163, 175], lineWidth: 0.2 },
    headStyles: { fillColor: [243, 244, 246], textColor: [17, 17, 17], fontStyle: 'bold', halign: 'center' },
    footStyles: { fillColor: [243, 244, 246], textColor: [17, 17, 17], fontStyle: 'bold', halign: 'right' },
    columnStyles: { 0: { cellWidth: 62 }, 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right', textColor: [4, 120, 87] }, 4: { halign: 'right', fontStyle: 'bold', textColor: [185, 28, 28] } }
  });
  for (const s of statements) createCustomerStatementPdf(s, store, doc);

  const uzs = totals.get('UZS');
  const caption = [
    `MOBILE PARTS — haftalik nasiya hisoboti (${displayDay(from)} - ${displayDay(to)})`,
    `Mijozlar: ${statements.length} ta`,
    ...(uzs ? [`Haftada nasiyaga: ${formatSom(uzs.buy, 'UZS')}`, `Haftada to'landi: ${formatSom(uzs.pay, 'UZS')}`, `Jami qarz: ${formatSom(uzs.debt, 'UZS')}`] : []),
    "1-sahifa — umumiy jadval, keyin har bir mijozning hisobi. Bu faylni mijozlarga yubormang."
  ].join('\n');
  return { data: pdfBuffer(doc), caption, fileName: `Haftalik_nasiya_${from}_${to}.pdf`, customers: statements.length };
}
