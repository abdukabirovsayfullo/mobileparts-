import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ClipboardCheck, History, Loader2, Minus, Plus, ScanLine } from 'lucide-react';
import type { InventoryCount, Product } from '../types';
import { formatMoney } from '../utils/formatters';

/** Sanoq qoralamasi: brauzer yopilsa ham yo'qolmaydi. */
interface Draft {
  startedAt: string;
  category: string;
  /** Sanoq boshlangandagi CRM qoldig'i (shu tovarlar sanaladi). */
  expected: Record<string, number>;
  counted: Record<string, number>;
  note: string;
}

const DRAFT_KEY = 'mp.inventoryDraft.v1';
const loadDraft = (): Draft | null => {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; }
};
const when = (iso: string) => new Date(iso).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const norm = (v: string) => v.toLowerCase().replace(/\s+/g, ' ').trim();

type Filter = 'hammasi' | 'sanalmagan' | 'farq';

/** Inventarizatsiya: tovarlarni sanash, CRM bilan solishtirish va farqni omborga yozish (tarixda iz qoladi). */
export function InventoryView({ products, categories, onApplied }: { products: Product[]; categories: string[]; onApplied: () => void | Promise<void> }) {
  const [draft, setDraft] = useState<Draft | null>(loadDraft);
  const [startCategory, setStartCategory] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('hammasi');
  const [flash, setFlash] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState<InventoryCount[]>([]);
  const [openHistory, setOpenHistory] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try { draft ? localStorage.setItem(DRAFT_KEY, JSON.stringify(draft)) : localStorage.removeItem(DRAFT_KEY); } catch { /* ixtiyoriy */ }
  }, [draft]);

  const loadHistory = () => fetch('/api/v1/inventory').then(r => r.json()).then(b => b.success && setHistory(b.data)).catch(() => undefined);
  useEffect(() => { void loadHistory(); }, []);

  const start = () => {
    const list = products.filter(p => !startCategory || p.category === startCategory);
    if (!list.length) { setMessage("Bu kategoriyada tovar yo'q."); return; }
    setDraft({ startedAt: new Date().toISOString(), category: startCategory, expected: Object.fromEntries(list.map(p => [p.id, Math.max(0, Math.round(p.stock))])), counted: {}, note: '' });
    setMessage('');
    setTimeout(() => searchRef.current?.focus(), 50);
  };

  const rows = useMemo(() => {
    if (!draft) return [];
    const byId = new Map(products.map(p => [p.id, p]));
    return Object.keys(draft.expected).map(id => {
      const p = byId.get(id);
      const expected = draft.expected[id];
      const counted = draft.counted[id];
      return { id, product: p, name: p?.name || "O'chirilgan tovar", barcode: p?.barcode || '', category: p?.category || '', cost: Number(p?.purchasePrice) || 0, expected, counted, diff: counted === undefined ? 0 : counted - expected };
    }).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }, [draft, products]);

  const q = norm(query);
  const visible = rows.filter(r =>
    (filter === 'hammasi' || (filter === 'sanalmagan' ? r.counted === undefined : r.counted !== undefined && r.diff !== 0)) &&
    (!q || norm(r.name).includes(q) || r.barcode.toLowerCase().includes(q)));

  const counted = rows.filter(r => r.counted !== undefined);
  const short = counted.filter(r => r.diff < 0);
  const over = counted.filter(r => r.diff > 0);
  const shortQty = short.reduce((s, r) => s - r.diff, 0);
  const overQty = over.reduce((s, r) => s + r.diff, 0);
  const shortCost = short.reduce((s, r) => s - r.diff * r.cost, 0);
  const overCost = over.reduce((s, r) => s + r.diff * r.cost, 0);

  const setCount = (id: string, value: number | undefined) => setDraft(d => {
    if (!d) return d;
    const next = { ...d.counted };
    if (value === undefined) delete next[id]; else next[id] = Math.max(0, Math.round(value));
    return { ...d, counted: next };
  });

  /** Shtrix-kod skaneri kodni yozib Enter bosadi: aniq mos tovarga +1. */
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const code = query.trim().toLowerCase();
    if (!code) return;
    const hit = rows.find(r => r.barcode && r.barcode.toLowerCase() === code) || (visible.length === 1 ? visible[0] : undefined);
    if (!hit) { setFlash(`"${query.trim()}" — bu sanoqda topilmadi`); return; }
    setCount(hit.id, (hit.counted ?? 0) + 1);
    setFlash(`${hit.name}: ${(hit.counted ?? 0) + 1} ta`);
    setQuery('');
  };

  const apply = async () => {
    if (!draft || !counted.length) return;
    const text = `${counted.length} ta tovar sanaldi.\nKam: ${shortQty} dona (${formatMoney(shortCost)})\nOrtiqcha: ${overQty} dona (${formatMoney(overCost)})\n` +
      `Sanalmagan ${rows.length - counted.length} ta tovarga tegilmaydi.\n\nFarqlar omborga yozilsinmi?`;
    if (!window.confirm(text)) return;
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/v1/inventory/apply', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startedAt: draft.startedAt, note: draft.note, category: draft.category, lines: counted.map(r => ({ productId: r.id, expected: r.expected, counted: r.counted })) })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Saqlanmadi.');
      setDraft(null);
      setMessage(`Sanoq saqlandi: ${body.data.totals.lines} ta tovar, kam ${body.data.totals.shortQty} dona, ortiqcha ${body.data.totals.overQty} dona.`);
      await onApplied();
      void loadHistory();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Saqlanmadi.');
    } finally {
      setBusy(false);
    }
  };

  const card = (label: string, value: React.ReactNode, tone = 'bg-white border-stone-200') => (
    <div className={`rounded-2xl border p-4 ${tone}`}><div className="text-xs font-bold text-stone-500">{label}</div><div className="mt-1 text-lg font-black text-stone-900">{value}</div></div>
  );

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="text-xl font-black text-stone-900 flex items-center gap-2"><ClipboardCheck className="w-6 h-6 text-amber-500" /> Inventarizatsiya (tovar sanash)</h2>
          <p className="text-sm text-stone-500">Tovarlarni sanab, CRMdagi qoldiq bilan solishtiring. Tasdiqlaganingizda farq omborga yoziladi va tarixda saqlanadi. Sanash paytidagi savdolar yo'qolmaydi.</p>
        </div>
        {!draft ? (
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-bold text-stone-600">Nimani sanaysiz?
              <select value={startCategory} onChange={e => setStartCategory(e.target.value)} className="mt-1 block h-12 rounded-xl border-2 border-stone-200 px-3 text-base font-bold">
                <option value="">Butun ombor ({products.length} ta tovar)</option>
                {categories.filter(c => products.some(p => p.category === c)).map(c => <option key={c} value={c}>{c} ({products.filter(p => p.category === c).length} ta)</option>)}
              </select>
            </label>
            <button type="button" onClick={start} className="h-12 rounded-xl bg-amber-400 px-5 font-black text-stone-950">Sanoqni boshlash</button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-bold text-stone-700">Boshlangan: {when(draft.startedAt)} · {draft.category || 'Butun ombor'}</span>
              <button type="button" onClick={() => window.confirm("Sanoq bekor qilinsinmi? Kiritilgan sonlar o'chadi, omborga hech narsa yozilmaydi.") && setDraft(null)} className="rounded-xl border-2 border-stone-200 px-3 py-2 font-bold text-stone-600">Sanoqni bekor qilish</button>
            </div>
            <div className="relative">
              <ScanLine className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
              <input ref={searchRef} type="search" value={query} onChange={e => { setQuery(e.target.value); setFlash(''); }} onKeyDown={onSearchKey}
                placeholder="Tovar nomi yoki shtrix-kod (skaner: har o'qishda +1)" aria-label="Tovar qidirish yoki skanerlash"
                className="w-full pl-11 pr-3 py-3 bg-stone-50 border-2 border-stone-200 rounded-xl text-base font-semibold focus:outline-none focus:border-amber-400" />
            </div>
            {flash && <p className="text-sm font-bold text-emerald-700">{flash}</p>}
            <div className="flex flex-wrap gap-1 bg-stone-100 p-1 rounded-xl text-sm font-bold w-fit">
              {([['hammasi', 'Hammasi'], ['sanalmagan', 'Sanalmaganlar'], ['farq', 'Farqi borlar']] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setFilter(k)} className={`px-3 py-2 rounded-lg ${filter === k ? 'bg-amber-400 text-stone-950' : 'text-stone-700'}`}>{l}</button>
              ))}
            </div>
          </>
        )}
        {message && <p className="text-sm font-bold text-stone-800 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600" /> {message}</p>}
      </div>

      {draft && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {card('Sanaldi', `${counted.length} / ${rows.length} ta`)}
            {card('To‘g‘ri', `${counted.length - short.length - over.length} ta`, 'bg-emerald-50 border-emerald-200')}
            {card('Kam (kamomad)', <span className="text-rose-700">{shortQty} dona · {formatMoney(shortCost)}</span>, 'bg-rose-50 border-rose-200')}
            {card('Ortiqcha', <span className="text-sky-700">{overQty} dona · {formatMoney(overCost)}</span>, 'bg-sky-50 border-sky-200')}
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
            <div className="hidden md:grid grid-cols-[1fr_7rem_13rem_8rem] gap-3 px-4 py-3 bg-stone-100 text-xs font-black text-stone-600 uppercase">
              <span>Tovar</span><span className="text-right">CRMda</span><span className="text-center">Sanaldi</span><span className="text-right">Farq</span>
            </div>
            <div className="divide-y divide-stone-100 max-h-[65vh] overflow-y-auto">
              {visible.slice(0, 300).map(r => (
                <div key={r.id} className={`grid grid-cols-[1fr_auto] md:grid-cols-[1fr_7rem_13rem_8rem] items-center gap-x-3 gap-y-2 px-4 py-3 ${r.diff < 0 ? 'bg-rose-50' : r.diff > 0 ? 'bg-sky-50' : ''}`}>
                  <div className="min-w-0"><div className="font-bold text-stone-900 truncate">{r.name}</div><div className="text-xs text-stone-500">{r.category}{r.barcode ? ` · ${r.barcode}` : ''}</div></div>
                  <div className="text-right text-sm"><span className="md:hidden text-stone-500">CRMda: </span><b>{r.expected}</b></div>
                  <div className="flex items-center justify-center gap-1 col-span-2 md:col-span-1">
                    <button type="button" aria-label="Kamaytirish" onClick={() => setCount(r.id, Math.max(0, (r.counted ?? 0) - 1))} className="h-11 w-11 rounded-xl border-2 border-stone-200 flex items-center justify-center"><Minus className="w-4 h-4" /></button>
                    <input inputMode="numeric" aria-label={`${r.name} sanalgan soni`} value={r.counted ?? ''} placeholder="—"
                      onChange={e => { const v = e.target.value.replace(/\D/g, ''); setCount(r.id, v === '' ? undefined : Number(v)); }}
                      className="h-11 w-20 rounded-xl border-2 border-stone-200 text-center text-lg font-black outline-none focus:border-amber-400" />
                    <button type="button" aria-label="Ko'paytirish" onClick={() => setCount(r.id, (r.counted ?? 0) + 1)} className="h-11 w-11 rounded-xl border-2 border-stone-200 flex items-center justify-center"><Plus className="w-4 h-4" /></button>
                    {r.counted === undefined && <button type="button" onClick={() => setCount(r.id, r.expected)} className="ml-1 h-11 rounded-xl bg-stone-100 px-2 text-xs font-bold">= {r.expected}</button>}
                  </div>
                  <div className="text-right font-black col-span-2 md:col-span-1">
                    {r.counted === undefined ? <span className="text-stone-400 text-sm">sanalmagan</span> : r.diff === 0 ? <span className="text-emerald-700">to‘g‘ri</span> : r.diff < 0 ? <span className="text-rose-700">{r.diff} kam</span> : <span className="text-sky-700">+{r.diff} ortiq</span>}
                  </div>
                </div>
              ))}
              {visible.length > 300 && <p className="p-3 text-center text-xs text-stone-500">Birinchi 300 tasi ko'rsatildi — qidiruv yoki filtrdan foydalaning.</p>}
              {!visible.length && <p className="p-6 text-center text-stone-500">Mos tovar yo'q.</p>}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-3">
            <input value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} placeholder="Izoh (ixtiyoriy): masalan, vitrina sanog'i" className="w-full h-11 rounded-xl border-2 border-stone-200 px-3 text-sm" />
            <button type="button" disabled={busy || !counted.length} onClick={apply} className="w-full h-14 rounded-xl bg-stone-950 text-white font-black text-base disabled:opacity-40 inline-flex items-center justify-center gap-2">
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <ClipboardCheck className="w-5 h-5" />} Farqlarni omborga yozish ({counted.length} ta tovar)
            </button>
            <p className="text-xs text-stone-500">Sanalmagan tovarlarning qoldig'i o'zgarmaydi. Sanoq qoralamasi shu qurilmada saqlanib turadi — sahifani yopsangiz ham yo'qolmaydi.</p>
          </div>
        </>
      )}

      <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-2">
        <h3 className="font-black text-stone-900 flex items-center gap-2"><History className="w-5 h-5 text-stone-500" /> Oldingi sanoqlar</h3>
        {!history.length && <p className="text-sm text-stone-500">Hali sanoq qilinmagan.</p>}
        {history.map(h => (
          <div key={h.id} className="rounded-xl border border-stone-200">
            <button type="button" onClick={() => setOpenHistory(openHistory === h.id ? '' : h.id)} className="w-full flex flex-wrap justify-between gap-2 px-3 py-2.5 text-left text-sm">
              <span><b>{when(h.createdAt)}</b> · {h.category || 'Butun ombor'} · {h.totals.lines} ta tovar{h.byName ? ` · ${h.byName}` : ''}{h.note ? ` · ${h.note}` : ''}</span>
              <span className="font-bold"><span className="text-rose-700">kam {h.totals.shortQty} ({formatMoney(h.totals.shortCost)})</span> · <span className="text-sky-700">ortiq {h.totals.overQty}</span></span>
            </button>
            {openHistory === h.id && (
              <div className="border-t border-stone-100 divide-y divide-stone-100 text-sm max-h-80 overflow-y-auto">
                {h.lines.filter(l => l.counted !== l.expected).map(l => (
                  <div key={l.productId} className="flex justify-between gap-2 px-3 py-2">
                    <span className="truncate">{l.name}</span>
                    <span className="whitespace-nowrap">CRMda {l.expected}, sanaldi {l.counted} → <b className={l.counted < l.expected ? 'text-rose-700' : 'text-sky-700'}>{l.counted - l.expected > 0 ? '+' : ''}{l.counted - l.expected}</b> · qoldiq {l.before} → {l.after}</span>
                  </div>
                ))}
                {h.lines.every(l => l.counted === l.expected) && <p className="px-3 py-2 text-emerald-700 font-bold">Hammasi to'g'ri chiqdi.</p>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
