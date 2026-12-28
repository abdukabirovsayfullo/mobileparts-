import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { StoreSettings } from '../types';
import { sanitizeText } from './pdfGenerator';
import { displayDay, formatSom } from './debtStatementReceipt';

/** Toshkent vaqti (ekrandagi bilan bir xil), qurilma soat mintaqasidan qat'i nazar. */
const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
import type { CustomerStatement } from './customerStatement';

const METHOD: Record<string, string> = { naqd: 'Naqd', click_payme: 'Click / Payme', uzum: 'Uzum', vazvrat: 'Tovar qaytarildi', avans: 'Oldingi haqqidan' };

/** Mijozga yuborish uchun A4 "Mijoz hisobi": kun bo'yicha xaridlar, to'lovlar, hozirgi umumiy qarz. */
export function createCustomerStatementPdf(s: CustomerStatement, store: StoreSettings): jsPDF {
  const som = (v: number) => formatSom(v, s.currency);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 60;

  // Sarlavha
  doc.setFillColor(24, 24, 27);
  doc.rect(14, 12, 182, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(sanitizeText(store.name.toUpperCase()), 20, 21);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(200, 200, 200);
  const contact = doc.splitTextToSize(sanitizeText(`Tel: ${store.phone || '-'} | Manzil: ${store.address || '-'}`), 126) as string[];
  doc.text(contact.slice(0, 2), 20, 27);
  doc.setFillColor(245, 158, 11);
  doc.roundedRect(152, 16, 38, 15, 2, 2, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('MIJOZ HISOBI', 156.5, 25);

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(10);
  const period = s.from || s.to ? `${s.from ? displayDay(s.from) : 'boshidan'} - ${s.to ? displayDay(s.to) : 'bugungacha'}` : 'Butun tarix';
  const meta: [string, string][] = [
    ['Mijoz:', s.name],
    ['Telefon:', s.phone && s.phone.replace(/\D/g, '').length > 3 ? s.phone : '-'],
    ['Davr:', period],
    ['Hisob sanasi:', formatDateTime(new Date().toISOString())]
  ];
  meta.forEach(([label, value], i) => {
    const y = 44 + i * 6;
    doc.setFont('helvetica', 'bold');
    doc.text(label, 14, y);
    doc.setFont('helvetica', 'normal');
    doc.text(sanitizeText(value), 42, y);
  });

  // Bitta jadval, vaqt tartibida: har bir sotuv ostida olgan tovarlari, to'lovlar alohida qator.
  type Line = { time: string; order: number; doc: string; details: string[]; pay?: number; debt?: number };
  const lines: Line[] = [];
  for (const day of s.days) {
    for (const p of day.purchases) {
      const details = p.items.length
        ? p.items.map((it) => `${sanitizeText(it.name)}  -  ${it.quantity} ta x ${som(it.unitPrice)}${it.returnedQty ? `  (${it.returnedQty} ta qaytarilgan)` : ''}`)
        : [sanitizeText(p.note || "Qo'lda yozilgan nasiya")];
      lines.push({ time: p.time, order: 0, doc: p.items.length ? 'SOTUV' : 'NASIYA', details, debt: p.amount });
    }
  }
  for (const p of s.payments) lines.push({ time: p.date, order: 1, doc: "MIJOZ TO'LOVI", details: [METHOD[p.method] || p.method], pay: p.amount });
  for (const p of s.returns) lines.push({ time: p.date, order: 1, doc: 'TOVAR QAYTARILDI', details: ['Qarzdan ayrildi'], pay: p.amount });
  lines.sort((a, b) => a.time.localeCompare(b.time) || a.order - b.order);

  const totalPay = lines.reduce((t, l) => t + (l.pay || 0), 0);
  const totalDebt = lines.reduce((t, l) => t + (l.debt || 0), 0);
  const body: any[] = lines.map((l) => [
    { content: `${l.doc}   ${formatDateTime(l.time)}\n${l.details.map((d) => `   ${d}`).join('\n')}`, styles: l.pay ? { fillColor: [240, 253, 244] } : {} },
    { content: l.pay ? som(l.pay) : '', styles: l.pay ? { fillColor: [240, 253, 244] } : {} },
    { content: l.debt ? som(l.debt) : '', styles: l.pay ? { fillColor: [240, 253, 244] } : {} }
  ]);
  if (!body.length) body.push([{ content: "Bu davrda xarid ham, to'lov ham yo'q", colSpan: 3, styles: { halign: 'center', textColor: [120, 113, 108] } }]);

  const status = s.currentDebt > 0
    ? { label: 'HOZIRGI QARZI', value: som(s.currentDebt), color: [185, 28, 28] as [number, number, number], fill: [254, 242, 242] as [number, number, number] }
    : s.credit > 0
      ? { label: 'HAQQI BOR (keyingi nasiyadan ayriladi)', value: som(s.credit), color: [4, 120, 87] as [number, number, number], fill: [236, 253, 245] as [number, number, number] }
      : { label: 'HOZIRGI HOLAT', value: "Qarzi yo'q", color: [4, 120, 87] as [number, number, number], fill: [236, 253, 245] as [number, number, number] };

  autoTable(doc, {
    startY: 70,
    head: [["Hujjat va olgan tovarlari", "To'lov", 'Qarz']],
    body,
    foot: [
      ['Jami', som(totalPay), som(totalDebt)],
      [{ content: status.label, styles: { textColor: status.color, fillColor: status.fill, fontSize: 11 } },
        { content: status.value, colSpan: 2, styles: { halign: 'center', textColor: status.color, fillColor: status.fill, fontSize: 12 } }]
    ],
    showFoot: 'lastPage',
    margin: { left: 14, right: 14 },
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 2, valign: 'top', textColor: [17, 17, 17], lineColor: [156, 163, 175], lineWidth: 0.2 },
    headStyles: { fillColor: [243, 244, 246], textColor: [17, 17, 17], halign: 'center', fontStyle: 'bold' },
    footStyles: { fillColor: [243, 244, 246], textColor: [17, 17, 17], fontStyle: 'bold', halign: 'right' },
    columnStyles: { 0: { cellWidth: 122 }, 1: { cellWidth: 30, halign: 'right', fontStyle: 'bold' }, 2: { cellWidth: 30, halign: 'right', fontStyle: 'bold' } },
    didParseCell: (data) => {
      if (data.section === 'foot' && data.column.index === 0) data.cell.styles.halign = 'left';
    }
  });

  const y = Math.min(lastY() + 7, 290);
  doc.setTextColor(120, 113, 108);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(sanitizeText("Qarz ustuni — nasiyaga olingan summa, To'lov ustuni — to'langan pul. Savollar bo'lsa, biz bilan bog'laning."), 14, y);
  return doc;
}

export const customerStatementFileName = (name: string, from: string, to: string) => {
  const safe = name.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'mijoz';
  return `Hisob_${safe}${from || to ? `_${from || 'boshi'}_${to || 'bugun'}` : ''}.pdf`;
};
