import React, { useEffect, useState } from 'react';
import { CloudUpload, Loader2 } from 'lucide-react';

interface Status {
  hasToken: boolean; backupChatId: string; backupEnabled: boolean; lastBackupAt: string; lastBackupError: string;
  weekly?: { hour: number; minute: number; lastSentCutoff: number; lastError: string };
}

const when = (iso: string) => new Date(iso).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Sozlamalar: har kecha butun bazani Rahbarning shaxsiy Telegramiga yuborish (server buzilsa ham nusxa qoladi). */
export function TelegramBackupPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [chatId, setChatId] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState<'' | 'save' | 'send' | 'weekly'>('');
  const [message, setMessage] = useState('');

  const apply = (s: Status) => { setStatus(s); setChatId(s.backupChatId); setEnabled(s.backupChatId ? s.backupEnabled : true); };
  useEffect(() => {
    fetch('/api/v1/backup/telegram').then(r => r.json()).then(b => b.success && apply(b.data)).catch(() => setMessage("Zaxira sozlamasi yuklanmadi."));
  }, []);

  const save = () => fetch('/api/v1/backup/telegram', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ backupChatId: chatId, backupEnabled: enabled }) }).then(r => r.json());

  /** "Hozir yuborish" avval kiritilgan Chat ID ni saqlaydi, keyin yuboradi. */
  const call = async (kind: 'save' | 'send' | 'weekly') => {
    setBusy(kind); setMessage('');
    try {
      let body = await save();
      if (body.success && kind === 'send') body = await fetch('/api/v1/backup/telegram/send', { method: 'POST' }).then(r => r.json());
      if (body.success && kind === 'weekly') body = await fetch('/api/v1/backup/telegram/weekly', { method: 'POST' }).then(r => r.json());
      if (body.data) apply(body.data);
      setMessage(body.success
        ? (kind === 'save' ? 'Saqlandi.' : kind === 'weekly' ? `Yuborish boshlandi: ${body.customers ?? 0} ta mijoz, har biri alohida PDF. Taxminan ${Math.max(1, Math.ceil((body.customers ?? 0) * 2 / 60))} daqiqada keladi.` : `Zaxira Telegramga yuborildi (${Math.round((body.size || 0) / 1024)} KB).`)
        : body.error || 'Xato.');
    } catch {
      setMessage("Server bilan aloqa yo'q.");
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="mb-5 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm space-y-3">
      <div>
        <div className="flex items-center gap-2"><CloudUpload className="h-5 w-5 text-sky-600" /><h2 className="font-black text-stone-900">Kunlik zaxira — Telegramga</h2></div>
        <p className="mt-1 text-xs text-stone-500">Har kecha 21:00 da (do'kon yopilgandan keyin) butun baza (tovarlar, savdo, nasiyalar, ta'mir) siqilgan fayl bo'lib shaxsiy Telegramingizga yuboriladi. Server buzilsa ham ma'lumot yo'qolmaydi. PIN-kodlar va bot tokeni faylga kirmaydi.</p>
      </div>
      {status && !status.hasToken && <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">Avval Telegram bot tokenini kiriting (AI tahlilchi yoki Mijozlar boti sozlamasida).</p>}
      <ol className="list-decimal pl-5 text-xs text-stone-600 space-y-0.5">
        <li>Telegramda do'kon botingizni ochib, <b>/start</b> yozing.</li>
        <li><b>@userinfobot</b> ga yozing — u sizning raqamli ID ingizni beradi (masalan 123456789).</li>
        <li>O'sha raqamni pastga kiriting va "Hozir yuborish" bilan sinab ko'ring.</li>
      </ol>
      <p className="text-xs font-bold text-rose-700">Guruh yoki kanal ID sini kiritmang: faylda mijozlarning telefonlari va qarzlari bor.</p>
      <div className="flex flex-wrap items-center gap-2">
        <input value={chatId} onChange={e => setChatId(e.target.value.replace(/[^\d-]/g, ''))} inputMode="numeric" placeholder="Shaxsiy Chat ID" aria-label="Zaxira uchun Chat ID"
          className="h-11 w-48 rounded-xl border-2 border-stone-200 px-3 text-base font-bold outline-none focus:border-sky-400" />
        <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Har kecha avtomatik</label>
        <button type="button" disabled={!!busy} onClick={() => call('save')} className="h-11 rounded-xl border-2 border-stone-200 px-4 text-sm font-bold disabled:opacity-40">{busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Saqlash'}</button>
        <button type="button" disabled={!!busy || !chatId} onClick={() => call('send')} className="h-11 rounded-xl bg-sky-600 px-4 text-sm font-black text-white disabled:opacity-40">{busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Hozir yuborish'}</button>
      </div>
      {status?.lastBackupAt && <p className="text-xs text-emerald-700 font-bold">Oxirgi zaxira: {when(status.lastBackupAt)}</p>}
      {status?.lastBackupError && <p className="text-xs text-rose-700">Oxirgi xato: {status.lastBackupError.slice(26) || status.lastBackupError}</p>}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2">
        <div className="font-black text-emerald-900 text-sm">Haftalik nasiya hisoboti — PDF</div>
        <p className="text-xs text-emerald-900">
          Har yakshanba {String(status?.weekly?.hour ?? 14).padStart(2, '0')}:{String(status?.weekly?.minute ?? 50).padStart(2, '0')} da (Toshkent) shu Chat ID ga avval qisqa umumiy xabar,
          keyin har bir mijozning hisobi alohida PDF bo'lib keladi (fayl nomida mijoz ismi): haftada nima oldi, qancha to'ladi, hozirgi qarzi.
          Botga ulangan mijozlarning har biriga ham shu vaqtda o'z hisobi PDF bo'lib boradi. Vaqtni "Telegram — mijozlar nasiya hisobi" bo'limida o'zgartirasiz.
        </p>
        <button type="button" disabled={!!busy || !chatId} onClick={() => call('weekly')} className="h-10 rounded-xl bg-emerald-600 px-4 text-sm font-black text-white disabled:opacity-40">{busy === 'weekly' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Haftalik hisobotni hozir yuborish'}</button>
        {status?.weekly?.lastError && <p className="text-xs text-rose-700">Oxirgi xato: {status.weekly.lastError.slice(26) || status.weekly.lastError}</p>}
      </div>
      {message && <p className="text-sm font-bold text-stone-800">{message}</p>}
    </section>
  );
}
