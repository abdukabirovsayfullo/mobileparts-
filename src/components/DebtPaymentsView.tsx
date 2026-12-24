import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Printer, Search, Wallet } from 'lucide-react';
import type { Currency, DebtRecord, StockMovement } from '../types';
import { dailyDebtPaymentReport, dailyDebtPaymentReceiptHtml, PaymentEvent } from '../utils/debtPaymentReport';
import { printThermalHtml } from '../utils/debtStatementReceipt';
import { formatMoney } from '../utils/formatters';
import { tashkentDate } from '../../server/expenseLogic';

const shiftDay = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const hm = (iso: string) => new Date(iso).toLocaleTimeString('uz-UZ', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' });

/** Qarz holati: musbat — qarz (qizil), 0 — yopilgan (yashil), manfiy — mijozning haqqi (yashil). */
function DebtState({ value, currency }: { value: number; currency: Currency }) {
  if (value > 0) return <span className="font-black text-red-600">{formatMoney(value, currency)}</span>;
  if (value === 0) return <span className="font-black text-emerald-700">0 — yopildi</span>;
  return <span className="font-black text-emerald-700">Haqqi {formatMoney(-value, currency)}</span>;
}

const methodText = (e: PaymentEvent) =>
  e.byMethod.naqd > 0 && e.byMethod.click_payme > 0
    ? `Naqd ${formatMoney(e.byMethod.naqd, e.currency)} + Click ${formatMoney(e.byMethod.click_payme, e.currency)}`
    : e.byMethod.click_payme > 0 ? 'Click / Payme' : 'Naqd';

/** "Nasiya to'lovlari" — kunma-kun: kim qancha to'ladi, to'lovdan oldin va keyin qancha qarzi bor. */
export function DebtPaymentsView({ debts, movements, storeName }: { debts: DebtRecord[]; movements: StockMovement[]; storeName: string }) {
  const today = tashkentDate();
  const [date, setDate] = useState(today);
  const [query, setQuery] = useState('');
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const report = useMemo(() => dailyDebtPaymentReport(debts, movements, date), [debts, movements, date]);
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  const events = report.events.filter(e =>
    (!onlyDuplicates || e.duplicateOf || report.events.some(o => o.duplicateOf === e.id)) &&
    (!q || e.name.toLowerCase().includes(q) || (digits.length >= 2 && e.phone.replace(/\D/g, '').includes(digits))));
  const usd = report.totals.USD.total > 0;

  const print = async () => {
    try {
      await printThermalHtml(dailyDebtPaymentReceiptHtml(report, date, storeName, (v, c) => formatMoney(v, c)));
    } catch (error) {
      console.error("[Print] Nasiya to'lovlari:", error);
      alert("Printer oynasi ochilmadi. Qayta urinib ko'ring.");
    }
  };

  const card = (label: string, value: React.ReactNode, tone = 'bg-white border-stone-200') => (
    <div className={`rounded-2xl border p-4 ${tone}`}><div className="text-xs font-bold text-stone-500">{label}</div><div className="mt-1 text-xl font-black text-stone-900">{value}</div></div>
  );

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-stone-900 flex items-center gap-2"><Wallet className="w-6 h-6 text-emerald-600" /> Nasiya to'lovlari</h2>
            <p className="text-sm text-stone-500">Kunlik hisobot: kim qancha to'ladi, to'lovdan oldin va keyin qancha qarzi bor.</p>
          </div>
          <button type="button" onClick={print} className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-stone-950 text-white font-bold text-sm"><Printer className="w-4 h-4" /> Kunlik hisobotni chop etish</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-label="Oldingi kun" onClick={() => setDate(shiftDay(date, -1))} className="p-3 rounded-xl border-2 border-stone-200"><ChevronLeft className="w-5 h-5" /></button>
          <input type="date" aria-label="To'lov sanasi" value={date} max={today} onChange={e => setDate(e.target.value || today)} className="px-3 py-3 border-2 border-stone-200 rounded-xl text-base font-bold" />
          <button type="button" aria-label="Keyingi kun" disabled={date >= today} onClick={() => setDate(shiftDay(date, 1))} className="p-3 rounded-xl border-2 border-stone-200 disabled:opacity-30"><ChevronRight className="w-5 h-5" /></button>
          <button type="button" onClick={() => setDate(today)} className={`px-4 py-3 rounded-xl text-sm font-bold ${date === today ? 'bg-amber-400 text-stone-950' : 'border-2 border-stone-200'}`}>Bugun</button>
          <div className="relative flex-1 min-w-[16rem]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
            <input type="search" aria-label="To'lov qilgan mijozni qidirish" value={query} onChange={e => setQuery(e.target.value)} placeholder="Mijoz ismi yoki telefoni..."
              className="w-full pl-11 pr-3 py-3 bg-stone-50 border-2 border-stone-200 rounded-xl text-base font-semibold focus:outline-none focus:border-amber-400" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {card('Jami olingan pul', <>{formatMoney(report.totals.UZS.total)}{usd && <span className="block text-base">+ {formatMoney(report.totals.USD.total, 'USD')}</span>}</>, 'bg-emerald-50 border-emerald-200')}
        {card('Naqd / Click', <span className="text-base">{formatMoney(report.totals.UZS.naqd)} / {formatMoney(report.totals.UZS.click_payme)}</span>)}
        {card("To'lov qilgan mijozlar", `${report.totals.UZS.customers + report.totals.USD.customers} ta`)}
        {card('Qarzini to‘liq yopganlar', `${report.totals.UZS.closed + report.totals.USD.closed} ta`)}
      </div>

      {report.duplicates > 0 && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2 text-amber-900">
            <AlertTriangle className="w-5 h-5 mt-0.5 shrink-0" />
            <div><b>{report.duplicates} ta to'lov ikki marta yozilgan bo'lishi mumkin.</b> Bitta mijozdan bir xil summa 15 daqiqa ichida yana yozilgan. Haqiqatan ikki marta to'laganini mijozdan so'rang; xato bo'lsa, Rahbar nasiyani tahrirlab tuzatadi.</div>
          </div>
          <button type="button" onClick={() => setOnlyDuplicates(!onlyDuplicates)} className="px-4 py-2 rounded-xl bg-amber-400 font-bold text-sm">{onlyDuplicates ? "Hammasini ko'rsatish" : "Faqat shularni ko'rsatish"}</button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="hidden md:grid grid-cols-[4.5rem_1.4fr_1fr_1.2fr_1fr_1.3fr] gap-3 px-4 py-3 bg-stone-100 text-xs font-black text-stone-600 uppercase">
          <span>Vaqt</span><span>Mijoz</span><span>To'lovdan oldin qarzi</span><span>To'ladi</span><span>To'lovdan keyin qarzi</span><span>Qaysi nasiyaga</span>
        </div>
        <div className="divide-y divide-stone-100">
          {events.map(e => (
            <div key={e.id} className={`grid grid-cols-2 md:grid-cols-[4.5rem_1.4fr_1fr_1.2fr_1fr_1.3fr] gap-x-3 gap-y-2 px-4 py-3 text-sm ${e.duplicateOf ? 'bg-amber-50' : ''}`}>
              <div className="font-bold text-stone-500 md:order-none">{hm(e.date)}</div>
              <div className="col-span-2 md:col-span-1 -order-1 md:order-none">
                <div className="font-black text-stone-900">{e.name}</div>
                <div className="text-xs text-stone-500">{e.phone}</div>
                {e.duplicateOf && <div className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-amber-800"><AlertTriangle className="w-3.5 h-3.5" /> Ikki marta yozilgan bo'lishi mumkin</div>}
              </div>
              <div><div className="md:hidden text-[11px] text-stone-500">To'lovdan oldin</div><DebtState value={e.before} currency={e.currency} />{e.atSale && <div className="text-[11px] text-stone-500">yangi xarid bilan</div>}</div>
              <div>
                <div className="md:hidden text-[11px] text-stone-500">To'ladi</div>
                <div className="font-black text-emerald-700 text-base">−{formatMoney(e.amount, e.currency)}</div>
                <div className="text-xs text-stone-500">{methodText(e)}{e.atSale ? ' · xarid paytida' : ''}{e.employees.length ? ` · ${e.employees.join(', ')}` : ''}</div>
              </div>
              <div><div className="md:hidden text-[11px] text-stone-500">To'lovdan keyin</div><DebtState value={e.after} currency={e.currency} /></div>
              <div className="col-span-2 md:col-span-1 text-xs text-stone-600 space-y-0.5">
                {e.parts.map(p => (
                  <div key={p.debtId} className="flex justify-between gap-2"><span className="truncate">{p.label}</span><span className="whitespace-nowrap">{formatMoney(p.amount, e.currency)}{p.label.startsWith("Ortiqcha") ? '' : p.remainingAfter > 0 ? ` · qoldi ${formatMoney(p.remainingAfter, e.currency)}` : ' · yopildi'}</span></div>
                ))}
              </div>
            </div>
          ))}
          {!events.length && <p className="p-8 text-center text-stone-500">{date === today ? "Bugun hali nasiya to'lovi yozilmagan." : "Bu kunda nasiya to'lovi yozilmagan."}</p>}
        </div>
      </div>
      <p className="text-xs text-stone-500">Tovar qaytarish va mijoz haqqini yangi nasiyaga o'tkazish pul to'lovi emas — bu ro'yxatga kirmaydi. Bekor qilingan nasiyalar hisobga olinmaydi.</p>
    </div>
  );
}
