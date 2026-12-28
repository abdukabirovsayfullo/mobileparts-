import React, { useEffect, useMemo, useState } from 'react';
import type { Currency, DebtRecord, StockMovement, StoreSettings } from '../types';
import { currencyOf } from '../utils/money';
import { formatMoney } from '../utils/formatters';
import { customerResolver } from '../utils/saleAccounting';
import { buildCustomerStatement, statementLines } from '../utils/customerStatement';
import { debtPaymentEvents } from '../utils/debtPaymentReport';
import { tashkentDate } from '../../server/expenseLogic';
import { FileDown, Wallet, RotateCcw, Loader2, Printer, Trash2, X } from 'lucide-react';

const METHOD: Record<string, string> = { naqd: 'Naqd', click_payme: 'Click / Payme', uzum: 'Uzum', vazvrat: 'Tovar qaytarildi', avans: 'Oldingi haqqidan' };
const dayLabel = (day: string) => {
  const [y, m, d] = day.split('-');
  return `${d}.${m}.${y}`;
};
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('uz-UZ', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit' });
const dateTimeLabel = (iso: string) => new Date(iso).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const monthStart = () => `${tashkentDate().slice(0, 8)}01`;

interface Props {
  debts: DebtRecord[];
  movements: StockMovement[];
  query: string;
  store: StoreSettings;
  /** "Mijoz to'lovi" panelini ochadi — to'lov mijozning umumiy qarzidan ayriladi. */
  onRequestPayment?: (customer: { name: string; phone?: string; currency: Currency }) => void;
  /** Haftalik qarz eslatmasi cheki (tovarlarsiz). */
  onPrintReminder?: (customer: { name: string; phone?: string; currency: Currency; totalDebt: number }) => void;
  /** Rahbar: mijoz va barcha nasiyalarini butunlay o'chirish. */
  onPurgeCustomer?: (customer: { name: string; phone?: string }) => Promise<boolean>;
  /** Mijoz ochildi/yopildi — ota sahifa boshqa panellarni yashiradi. */
  onFocusChange?: (open: boolean) => void;
}

/** Mijoz tarixi: nima olgani (kun bo'yicha), to'lovlari va umumiy qarzi. Xaridlar "yopilgan" deb belgilanmaydi. */
export function CustomerDebtHistory({ debts, movements, query, store, onRequestPayment, onPrintReminder, onPurgeCustomer, onFocusChange }: Props) {
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgeText, setPurgeText] = useState('');
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [selected, setSelected] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [onlyActive, setOnlyActive] = useState(true);
  const [pdfBusy, setPdfBusy] = useState(false);

  const groups = useMemo(() => {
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
  }, [debts]);

  const q = query.trim().toLowerCase();
  const visible = groups.filter((g) => (!onlyActive || g.remaining > 0) && `${g.name} ${g.phone}`.toLowerCase().includes(q));
  // Ro'yxatdan mijoz tanlanmaguncha faqat ro'yxat; tanlangach faqat shu mijoz (to'lovdan keyin qarzi 0 bo'lsa ham yopilmaydi).
  const chosen = selected ? groups.find((g) => g.key === selected) : undefined;
  useEffect(() => { onFocusChange?.(!!chosen); }, [!!chosen]);
  useEffect(() => () => onFocusChange?.(false), []);
  const open = (key: string) => { setSelected(key); setFrom(''); setTo(''); window.scrollTo({ top: 0 }); };

  const statement = useMemo(
    () => (chosen ? buildCustomerStatement(debts, movements, chosen.name, chosen.phone, chosen.currency, from, to) : null),
    [debts, movements, chosen?.key, chosen?.name, chosen?.phone, chosen?.currency, from, to]
  );
  const money = (n: number) => formatMoney(n, chosen?.currency || 'UZS');
  const lines = useMemo(() => (statement ? statementLines(statement) : []), [statement]);
  // Har bir to'lovdan oldingi va keyingi umumiy qarz ("Nasiya to'lovlari" sahifasi bilan bir xil hisob).
  const paymentEvents = useMemo(
    () => (chosen ? debtPaymentEvents(debts, movements, () => true).filter((e) => e.customerKey === chosen.key) : []),
    [debts, movements, chosen?.key]
  );
  const eventFor = (date: string) => paymentEvents.find((e) => Math.abs(new Date(e.date).getTime() - new Date(date).getTime()) <= 5000);
  const shownEvents = new Set<string>();
  const debtLabel = (v: number) => (v > 0 ? money(v) : v === 0 ? '0' : `haqqi ${money(-v)}`);
  const phoneTail = chosen?.phone.replace(/\D/g, '').slice(-9);
  const shared = !!phoneTail && phoneTail.length === 9 && groups.some((g) => g.key !== chosen?.key && g.phone.replace(/\D/g, '').slice(-9) === phoneTail);

  const savePdf = async () => {
    if (!statement) return;
    setPdfBusy(true);
    try {
      const [{ createCustomerStatementPdf, customerStatementFileName }, { triggerPdfDownload }] = await Promise.all([
        import('../utils/customerStatementPdf'),
        import('../utils/pdfGenerator')
      ]);
      const doc = createCustomerStatementPdf(statement, store);
      if (!triggerPdfDownload(doc, customerStatementFileName(statement.name, from, to))) {
        alert('PDF saqlanmadi. Brauzerda yuklab olishga ruxsat berilganini tekshiring.');
      }
    } catch (error) {
      console.error('[PDF] Mijoz hisobi:', error);
      alert("PDF tayyorlanmadi. Qayta urinib ko'ring.");
    } finally {
      setPdfBusy(false);
    }
  };

  const quick = (kind: 'bugun' | 'oy' | 'hammasi') => {
    if (kind === 'hammasi') { setFrom(''); setTo(''); return; }
    setFrom(kind === 'bugun' ? tashkentDate() : monthStart());
    setTo(tashkentDate());
  };

  if (!chosen) {
    return (
      <section className="bg-white rounded-2xl border p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-black">Mijozlar · {visible.length}</h3>
          <label className="flex gap-2 text-xs"><input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} />Faqat qarzi bor mijozlar</label>
        </div>
        <div className="divide-y border rounded-xl overflow-hidden">
          {visible.map((g) => (
            <button type="button" key={g.key} onClick={() => open(g.key)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left bg-white hover:bg-amber-50 cursor-pointer">
              <span className="min-w-0">
                <strong className="block text-sm truncate">{g.name}</strong>
                <span className="text-xs text-stone-500">{g.phone || 'Telefon kiritilmagan'}</span>
              </span>
              <span className="flex items-center gap-3 shrink-0">
                <strong className={g.remaining > 0 ? 'text-rose-700' : 'text-emerald-700'}>{g.remaining > 0 ? formatMoney(g.remaining, g.currency) : 'Qarzi yo‘q'}</strong>
                <span className="text-stone-400 text-lg">›</span>
              </span>
            </button>
          ))}
          {!visible.length && <p className="p-4 text-sm text-stone-500">Mijoz topilmadi.</p>}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <button type="button" onClick={() => setSelected('')}
        className="inline-flex items-center gap-1.5 rounded-xl border bg-white px-3 py-2 text-sm font-bold hover:bg-stone-50 cursor-pointer">
        ← Mijozlar ro'yxati
      </button>

      {chosen && statement && (
        <div className="min-w-0 space-y-4">
          <header className="rounded-2xl bg-stone-950 text-white p-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs text-amber-300 font-bold">MIJOZ HISOBI</p>
              <h2 className="text-xl font-black mt-1">{chosen.name}</h2>
              <p className="text-sm text-stone-300">{chosen.phone || 'Telefon kiritilmagan'} · {chosen.currency === 'USD' ? 'Dollar' : "So'm"}</p>
              <p className="mt-3 text-xs text-stone-300">Umumiy qarz</p>
              <strong className={`text-3xl ${statement.currentDebt > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>{statement.currentDebt > 0 ? money(statement.currentDebt) : "Qarzi yo'q"}</strong>
              {statement.credit > 0 && <p className="mt-1 text-sm font-bold text-emerald-300">Haqqi bor: {money(statement.credit)} — keyingi nasiyadan ayriladi</p>}
            </div>
            <div className="flex flex-col items-end gap-2">
              {onRequestPayment && statement.currentDebt > 0 && (
                <button type="button" onClick={() => onRequestPayment({ name: chosen.name, phone: chosen.phone, currency: chosen.currency })}
                  className="px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white font-black inline-flex items-center gap-2 cursor-pointer">
                  <Wallet className="w-5 h-5" /> To'lov qabul qilish
                </button>
              )}
              <div className="flex gap-2">
                {onPrintReminder && statement.currentDebt > 0 && (
                  <button type="button" onClick={() => onPrintReminder({ name: chosen.name, phone: chosen.phone, currency: chosen.currency, totalDebt: statement.currentDebt })}
                    className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer" title="Qarz eslatmasi cheki (tovarlarsiz)">
                    <Printer className="w-4 h-4" /> Eslatma chek
                  </button>
                )}
                {onPurgeCustomer && (
                  <button type="button" onClick={() => { setPurgeText(''); setPurgeOpen(true); }}
                    className="px-3 py-2 rounded-xl bg-red-600/20 hover:bg-red-600/40 text-red-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                    <Trash2 className="w-4 h-4" /> Mijozni o'chirish
                  </button>
                )}
              </div>
            </div>
          </header>

          {shared && <p className="bg-amber-50 border border-amber-300 rounded-xl p-3 text-xs">Bu telefon boshqa ismda ham yozilgan. Hisoblar alohida saqlanmoqda. Mijozning haqiqiy telefonini aniqlashtiring.</p>}

          <div className="bg-white border rounded-xl p-3 flex flex-wrap gap-3 items-end">
            <label className="text-xs font-bold">Sanadan<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="block border rounded-lg p-2 mt-1" /></label>
            <label className="text-xs font-bold">Sanagacha<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="block border rounded-lg p-2 mt-1" /></label>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => quick('bugun')} className="border rounded-lg px-2.5 py-2 text-xs font-bold hover:bg-stone-50 cursor-pointer">Bugun</button>
              <button type="button" onClick={() => quick('oy')} className="border rounded-lg px-2.5 py-2 text-xs font-bold hover:bg-stone-50 cursor-pointer">Shu oy</button>
              <button type="button" onClick={() => quick('hammasi')} className="border rounded-lg px-2.5 py-2 text-xs font-bold hover:bg-stone-50 cursor-pointer">Butun tarix</button>
            </div>
            <button type="button" onClick={savePdf} disabled={pdfBusy}
              className="ml-auto px-4 py-2 rounded-xl bg-stone-950 hover:bg-stone-800 disabled:opacity-50 text-amber-400 text-sm font-black inline-flex items-center gap-2 cursor-pointer">
              {pdfBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />} PDF saqlash
            </button>
          </div>


          {/* 1C uslubida: bitta jadval, vaqt tartibida — har bir sotuv ostida tovarlari, to'lovlar yashil qatorda. */}
          <div className="bg-white border rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 border-b bg-stone-50 flex justify-between items-center">
              <strong className="text-sm">Hisob {from || to ? '(tanlangan davr)' : '(butun tarix)'}</strong>
              <span className="text-xs text-stone-500">Eng eskisi tepada</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[560px]">
                <thead>
                  <tr className="bg-stone-100 text-xs text-stone-600">
                    <th className="text-left px-3 py-2 border-b">Hujjat va olgan tovarlari</th>
                    <th className="text-right px-3 py-2 border-b w-32">To'lov</th>
                    <th className="text-right px-3 py-2 border-b w-32">Qarz</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, li) => {
                    const isPay = l.kind === 'pay' || l.kind === 'ret';
                    const ev = l.kind === 'pay' ? eventFor(l.time) : undefined;
                    const showEv = !!ev && !shownEvents.has(ev.id);
                    if (ev && showEv) shownEvents.add(ev.id);
                    return (
                      <tr key={li} className={`align-top border-b ${l.kind === 'ret' ? 'bg-sky-50' : isPay ? 'bg-emerald-50' : ''}`}>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <b className={l.kind === 'ret' ? 'text-sky-800' : isPay ? 'text-emerald-800' : 'text-stone-900'}>
                              {l.kind === 'sale' ? 'Sotuv' : l.kind === 'note' ? 'Nasiya' : l.kind === 'pay' ? "Mijoz to'lovi" : 'Tovar qaytarildi'}
                            </b>
                            <span className="text-xs text-stone-500">{dateTimeLabel(l.time)}</span>
                            {isPay && <span className="text-xs text-stone-600">· {METHOD[l.method || ''] || l.method}{l.employeeName ? ` · ${l.employeeName}` : ''}</span>}
                          </div>
                          {l.kind === 'sale' && (
                            <div className="mt-1 space-y-0.5">
                              {l.items.map((it, ii) => (
                                <div key={ii} className="flex flex-wrap justify-between gap-x-3 pl-3 text-[13px] text-stone-700">
                                  <span>
                                    {it.name}
                                    {it.returnedQty > 0 && <span className="ml-2 inline-flex items-center gap-0.5 text-[11px] text-sky-700 font-bold"><RotateCcw className="w-3 h-3" />{it.returnedQty} ta qaytarilgan</span>}
                                  </span>
                                  <span className="text-stone-500 whitespace-nowrap">{it.quantity} ta × {money(it.unitPrice)}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          {l.kind === 'note' && <div className="mt-1 pl-3 text-[13px] italic text-stone-700">{l.note}</div>}
                          {showEv && ev && <div className="mt-1 pl-3 text-xs font-bold text-stone-700">Qarzi: {debtLabel(ev.before)} → {debtLabel(ev.after)}</div>}
                        </td>
                        <td className="px-3 py-2 text-right font-bold whitespace-nowrap text-emerald-700">{l.pay ? money(l.pay) : ''}</td>
                        <td className="px-3 py-2 text-right font-bold whitespace-nowrap">{l.debt ? money(l.debt) : ''}</td>
                      </tr>
                    );
                  })}
                  {!lines.length && <tr><td colSpan={3} className="px-4 py-6 text-center text-stone-500">Bu davrda xarid ham, to'lov ham yo'q.</td></tr>}
                </tbody>
                <tfoot>
                  <tr className="bg-stone-100 font-black">
                    <td className="px-3 py-2">Jami</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-emerald-700">{money(lines.reduce((t, l) => t + (l.pay || 0), 0))}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{money(lines.reduce((t, l) => t + (l.debt || 0), 0))}</td>
                  </tr>
                  <tr className={statement.currentDebt > 0 ? 'bg-red-50' : 'bg-emerald-50'}>
                    <td className={`px-3 py-3 font-black ${statement.currentDebt > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {statement.currentDebt > 0 ? 'Hozirgi qarzi' : statement.credit > 0 ? 'Haqqi bor (keyingi nasiyadan ayriladi)' : 'Hozirgi holat'}
                    </td>
                    <td colSpan={2} className={`px-3 py-3 text-center text-lg font-black ${statement.currentDebt > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {statement.currentDebt > 0 ? money(statement.currentDebt) : statement.credit > 0 ? money(statement.credit) : "Qarzi yo'q"}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {purgeOpen && chosen && onPurgeCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => !purgeBusy && setPurgeOpen(false)}>
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base text-red-700 flex items-center gap-2"><Trash2 className="w-5 h-5" /> Mijozni butunlay o'chirish</h3>
              <button type="button" onClick={() => setPurgeOpen(false)} className="text-stone-400 hover:text-stone-900 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="text-sm text-stone-700 space-y-1">
              <div><b>{chosen.name}</b> {chosen.phone && <span className="text-stone-500">· {chosen.phone}</span>}</div>
              <div>Barcha nasiyalari ({chosen.count} ta yozuv), to'lovlar tarixi, mijozlar ro'yxatidagi yozuvi va Telegram ulanishi o'chiriladi.</div>
              {statement && statement.currentDebt > 0 && <div className="text-red-700 font-bold">Hozirgi qarzi {money(statement.currentDebt)} — u ham hisobdan yo'qoladi.</div>}
              <div className="text-xs text-stone-500">Sotuv tarixi (kunlik savdo, ombor) o'zgarmaydi. Bu amalni qaytarib bo'lmaydi.</div>
            </div>
            <label className="block text-xs font-bold text-stone-700">
              Tasdiqlash uchun <span className="text-red-700">O'CHIRISH</span> deb yozing
              <input value={purgeText} onChange={(e) => setPurgeText(e.target.value)} autoFocus
                className="mt-1 w-full px-3 py-2 border-2 border-stone-200 rounded-xl text-sm font-bold focus:outline-none focus:border-red-400" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPurgeOpen(false)} className="px-4 py-2 rounded-xl bg-stone-100 text-sm font-bold cursor-pointer">Bekor</button>
              <button type="button" disabled={purgeText.trim().toUpperCase() !== "O'CHIRISH" || purgeBusy}
                onClick={async () => {
                  setPurgeBusy(true);
                  const ok = await onPurgeCustomer({ name: chosen.name, phone: chosen.phone });
                  setPurgeBusy(false);
                  if (ok) { setPurgeOpen(false); setSelected(''); }
                }}
                className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-sm font-black cursor-pointer">
                {purgeBusy ? "O'chirilmoqda…" : "Butunlay o'chirish"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
