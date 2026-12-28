import test from 'node:test';
import assert from 'node:assert/strict';
import type { DebtRecord, StoreSettings } from '../src/types';
import { ownerWeeklyFiles, weekRange } from './weeklyStatements';
import { lastSunday } from './customerTelegramLogic';
import { buildCustomerStatement, statementLines } from '../src/utils/customerStatement';

const store = { name: 'Test do‘kon', phone: '+998900000000', address: 'Test' } as StoreSettings;
const debt = (id: string, name: string, phone: string, createdAt: string, total: number, paid: { date: string; amount: number }[] = []): DebtRecord => ({
  id, customerName: name, customerPhone: phone, totalDebt: total,
  paidAmount: paid.reduce((s, p) => s + p.amount, 0), remainingAmount: total - paid.reduce((s, p) => s + p.amount, 0),
  status: total - paid.reduce((s, p) => s + p.amount, 0) > 0 ? 'faol' : 'yopildi', createdAt, dueDate: createdAt.slice(0, 10), notes: 'Test',
  paymentHistory: paid.map(p => ({ ...p, method: 'naqd' as const }))
} as unknown as DebtRecord);

test('yakshanba 14:50 kesimi', () => {
  const cutoff = lastSunday(Date.parse('2027-01-05T10:00:00Z'), 14, 50);
  assert.equal(new Date(cutoff).toISOString(), '2027-01-03T09:50:00.000Z');
  assert.deepEqual(weekRange(cutoff), { from: '2026-12-28', to: '2027-01-03' });
  // 14:49 da hali o'tgan haftaniki.
  assert.equal(lastSunday(Date.parse('2027-01-03T09:49:00Z'), 14, 50), Date.parse('2026-12-27T09:50:00Z'));
});

test('davr boshidagi qarz: avvalgi qarz + haftada olgan − to\'lagan = hozirgi qarz', () => {
  const debts = [
    debt('a', 'Test Mijoz', '+998901234567', '2026-12-20T08:00:00Z', 300000, [{ date: '2026-12-29T08:00:00Z', amount: 100000 }]),
    debt('b', 'Test Mijoz', '+998901234567', '2026-12-30T08:00:00Z', 50000)
  ];
  const s = buildCustomerStatement(debts, [], 'Test Mijoz', '+998901234567', 'UZS', '2026-12-28', '');
  const lines = statementLines(s, '2027-01-03');
  assert.equal(lines[0].kind, 'open');
  assert.equal(lines[0].debt, 300000);
  const debtSum = lines.reduce((t, l) => t + (l.debt || 0), 0), paySum = lines.reduce((t, l) => t + (l.pay || 0), 0);
  assert.equal(debtSum - paySum, s.currentDebt);
  assert.equal(s.currentDebt, 250000);
});

test('Rahbar uchun: har bir mijoz alohida PDF, fayl nomida ismi', () => {
  const debts = [
    debt('a', 'Test Bir', '+998901111111', '2026-12-29T08:00:00Z', 120000),
    debt('c', 'Test Uch', '+998903333333', '2026-12-30T08:00:00Z', 300000),
    debt('b', 'Test Ikki', '+998902222222', '2026-11-01T08:00:00Z', 80000, [{ date: '2026-11-02T08:00:00Z', amount: 80000 }])
  ];
  const { summary, files } = ownerWeeklyFiles(debts, [], store, Date.parse('2027-01-03T09:50:00Z'));
  assert.equal(files.length, 2, 'qarzi yo‘q va haftada harakatsiz mijoz kirmaydi');
  assert.deepEqual(files.map(f => f.fileName), ['Test_Uch_2026-12-28.pdf', 'Test_Bir_2026-12-28.pdf'], 'qarzi kattasi birinchi');
  assert.match(files[0].caption, /Test Uch/);
  assert.match(files[0].caption, /Hozirgi qarzi: 300 000/);
  for (const f of files) assert.equal(f.render().subarray(0, 5).toString(), '%PDF-');
  assert.match(summary, /Mijozlar: 2 ta/);
  assert.match(summary, /Jami qarz: 420 000/);
});

test('Rahbarga yuborish: umumiy xabar + har biri alohida fayl; to‘xtasa takrorlanmaydi', async () => {
  const os = await import('node:os'), fs = await import('node:fs'), path = await import('node:path');
  const cwd = process.cwd();
  process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'mp-weekly-owner-')));
  process.env.POS_OWNER_PIN ||= '6719';
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  const sent: string[] = [];
  let failAt = 3;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const method = String(input).split('/').pop();
    if (failAt === sent.length) { failAt = -1; return new Response(JSON.stringify({ ok: false, error_code: 500, description: 'test' })); }
    if (method === 'sendMessage') sent.push('summary');
    if (method === 'sendDocument') sent.push(String(((init?.body as FormData).get('document') as File).name));
    return new Response(JSON.stringify({ ok: true, result: {} }));
  }) as typeof fetch;
  // Pauzalarni tezlashtirish.
  (globalThis as any).setTimeout = (fn: () => void) => originalSetTimeout(fn, 0);
  try {
    const { dataStore } = await import('./dataStore');
    const { sendOwnerWeeklyNow } = await import('./telegramBackup');
    dataStore.setTelegramConfig({ botToken: 'test', backupChatId: '123456789' });
    const state = dataStore.getState();
    const now = new Date().toISOString();
    state.debts.push(
      debt('w1', 'Test Bir', '+998901111111', now, 100000),
      debt('w2', 'Test Ikki', '+998902222222', now, 200000),
      debt('w3', 'Test Uch', '+998903333333', now, 300000)
    );
    const cutoff = Date.now();
    const first = await sendOwnerWeeklyNow(new Date(), cutoff);
    assert.equal(first.success, false);
    assert.equal(sent.length, 3, 'xabar + 2 fayl, keyin xato');
    assert.equal(sent[0], 'summary');
    assert.match(sent[1], /^Test_Uch_\d{4}-\d{2}-\d{2}\.pdf$/, 'qarzi kattasi birinchi, ismi bilan');
    assert.match(sent[2], /^Test_Ikki_/);
    const second = await sendOwnerWeeklyNow(new Date(), cutoff);
    assert.equal(second.success, true);
    assert.equal(sent.length, 4, 'xabar va oldin ketgan fayllar qayta yuborilmadi');
    assert.equal(new Set(sent).size, 4);
    assert.equal(dataStore.getTelegramConfig().lastOwnerWeeklyCutoff, cutoff);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
    process.chdir(cwd);
  }
});

test('Rahbar hisoboti: kesimdan keyin bir marta, eskirgani yuborilmaydi', async () => {
  process.env.POS_OWNER_PIN ||= '6719';
  const { ownerWeeklyDue } = await import('./telegramBackup');
  const schedule = { hour: 14, minute: 50 };
  const cutoff = Date.parse('2027-01-03T09:50:00Z');
  const cfg = { backupChatId: '123456789', lastOwnerWeeklyCutoff: cutoff - 7 * 86400000 };
  assert.equal(ownerWeeklyDue(cfg, schedule, new Date(cutoff - 60000)), null);
  assert.equal(ownerWeeklyDue(cfg, schedule, new Date(cutoff + 30000)), cutoff);
  assert.equal(ownerWeeklyDue({ ...cfg, lastOwnerWeeklyCutoff: cutoff }, schedule, new Date(cutoff + 30000)), null);
  assert.equal(ownerWeeklyDue(cfg, schedule, new Date(cutoff + 7 * 3600000)), null);
  assert.equal(ownerWeeklyDue({ ...cfg, backupChatId: '' }, schedule, new Date(cutoff + 30000)), null);
});
