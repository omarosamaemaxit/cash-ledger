import test from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS } from '../src/strings.js';
import { ledgerWorkbook } from '../src/export-ledger.js';
import {
  emptyFilters, filterRows, filterTotals, foldText, hasFilters,
  monthStart, previousMonth, statementFor, yearStart,
} from '../src/report.mjs';

const row = (over = {}) => ({
  id: '0b7d6f2e-1c3a-4d5e-8f90-112233445566', date: '2026-12-17', kind: 'in', cents: 50000,
  account: 'الخزنة', source: 'مبيعات', note: '', by: 'عمر', timestamp: '2026-12-17T09:00:00.000Z',
  receipts: 0, voided: false, ...over,
});

test('the entries list narrows by period, account, direction, amount and words', () => {
  const rows = [
    row({ id: 'a', date: '2026-11-30', cents: 100000 }),
    row({ id: 'b', date: '2026-12-01', kind: 'out', cents: 12550, source: 'بوفيه', note: 'بوفيه الضيافة' }),
    row({ id: 'c', date: '2026-12-15', cents: 250000, account: 'البنك' }),
    row({ id: 'd', date: '2026-12-31', kind: 'out', cents: 80000, account: 'البنك', source: '', note: 'إيجار ديسمبر' }),
  ];
  // The period is inclusive at both ends, which is what a statement for December means.
  assert.deepEqual(filterRows(rows, { from: '2026-12-01', to: '2026-12-31' }).map(r => r.id), ['b', 'c', 'd']);
  assert.deepEqual(filterRows(rows, { from: '2026-12-02' }).map(r => r.id), ['c', 'd']);
  assert.deepEqual(filterRows(rows, { to: '2026-12-15' }).map(r => r.id), ['a', 'b', 'c']);
  assert.deepEqual(filterRows(rows, { account: 'البنك' }).map(r => r.id), ['c', 'd']);
  assert.deepEqual(filterRows(rows, { kind: 'out' }).map(r => r.id), ['b', 'd']);
  assert.deepEqual(filterRows(rows, { min: '800.00' }).map(r => r.id), ['a', 'c', 'd']);
  assert.deepEqual(filterRows(rows, { max: '800' }).map(r => r.id), ['b', 'd']);
  assert.deepEqual(filterRows(rows, { min: '100', max: '1000' }).map(r => r.id), ['a', 'b', 'd']);
  // A word is matched against the note and the reason, in either language's letters and marks.
  assert.deepEqual(filterRows(rows, { words: 'الضيافه' }).map(r => r.id), ['b']);
  assert.deepEqual(filterRows(rows, { words: 'إيجار' }).map(r => r.id), ['d']);
  assert.deepEqual(filterRows(rows, { words: 'مبيعات' }).map(r => r.id), ['a', 'c']);
  assert.deepEqual(filterRows(rows, { account: 'البنك', kind: 'out', words: 'ايجار' }).map(r => r.id), ['d']);
  // An empty or unreadable value leaves that filter out instead of matching nothing.
  assert.equal(filterRows(rows, { from: '', to: '', kind: 'sideways', min: 'abc' }).length, 4);
  assert.equal(filterRows(rows, {}).length, 4);
  assert.equal(filterRows(rows, emptyFilters()).length, 4);
});

test('filters know when they are doing something, and add up what they left', () => {
  assert.equal(hasFilters(emptyFilters()), false);
  assert.equal(hasFilters({ words: '   ' }), false);
  assert.equal(hasFilters({ from: '2026-12-01' }), true);
  assert.equal(hasFilters({ to: '2026-12-31' }), true);
  assert.equal(hasFilters({ account: 'الخزنة' }), true);
  assert.equal(hasFilters({ kind: 'in' }), true);
  assert.equal(hasFilters({ min: '10' }), true);
  assert.equal(hasFilters({ max: '10' }), true);
  assert.equal(hasFilters({ words: 'بوفيه' }), true);
  assert.deepEqual(filterTotals([row({ kind: 'in', cents: 50000 }), row({ kind: 'out', cents: 12550 }), row({ kind: 'out', cents: 7450 })]),
    { count: 3, inCents: 50000, outCents: 20000, net: 30000 });
  assert.deepEqual(filterTotals([]), { count: 0, inCents: 0, outCents: 0, net: 0 });
  assert.equal(foldText('  بوفيه   الضيافة '), foldText('بوفيه الضيافه'));
});

test('a statement starts from the opening balance plus everything recorded before it', () => {
  const rows = [
    row({ id: 'old', date: '2026-11-01', cents: 40000 }),
    row({ id: 'one', date: '2026-12-02', kind: 'out', cents: 12550, source: '', note: 'بوفيه' }),
    row({ id: 'two', date: '2026-12-10', cents: 90000 }),
    row({ id: 'other', date: '2026-12-05', cents: 7000, account: 'البنك' }),
    row({ id: 'pending', date: '2026-12-11', kind: 'out', cents: 1000, source: '', note: 'لسه', pending: true }),
    row({ id: 'after', date: '2027-01-03', kind: 'out', cents: 5000, source: '', note: 'بعد الفترة' }),
  ];
  const st = statementFor({ account: 'الخزنة', opening: 100000, rows, from: '2026-12-01', to: '2026-12-31' });
  assert.equal(st.opening, 140000, 'the opening balance plus the entry before the period');
  assert.deepEqual(st.movements.map(m => m.id), ['one', 'two'], 'oldest first, only this account and this period');
  assert.deepEqual(st.movements.map(m => m.running), [127450, 217450]);
  assert.equal(st.inCents, 90000);
  assert.equal(st.outCents, 12550);
  assert.equal(st.net, 77450);
  assert.equal(st.closing, 217450);
  assert.equal(st.count, 2);
  assert.equal(st.beforeCount, 1);
});

test('the closing balance is the account balance when the period covers everything', () => {
  const opening = 250000;
  const rows = [
    row({ id: 'a', date: '2026-10-02', cents: 60000 }),
    row({ id: 'b', date: '2026-11-11', kind: 'out', cents: 45000, source: '', note: 'تاكسي' }),
    row({ id: 'c', date: '2026-12-19', kind: 'out', cents: 12550, source: '', note: 'بوفيه' }),
  ];
  const balance = opening + rows.reduce((n, r) => n + (r.kind === 'in' ? r.cents : -r.cents), 0);
  const st = statementFor({ account: 'الخزنة', opening, rows, from: '', to: '' });
  assert.equal(st.opening, opening);
  assert.equal(st.closing, balance);
  assert.equal(st.count, 3);
  assert.equal(st.beforeCount, 0);
});

test('an account without an opening balance says so instead of inventing a figure', () => {
  const rows = [row({ id: 'a', date: '2026-12-02', cents: 60000 })];
  const st = statementFor({ account: 'الخزنة', opening: null, rows, from: '2026-12-01', to: '2026-12-31' });
  assert.equal(st.opening, null);
  assert.equal(st.closing, null);
  assert.deepEqual(st.movements.map(m => m.running), [null]);
  assert.equal(st.inCents, 60000);
});

test('a period with nothing in it is an empty statement, not a broken one', () => {
  const st = statementFor({ account: 'الخزنة', opening: 100000, rows: [row({ id: 'a', date: '2026-11-01' })], from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(st.movements, []);
  assert.equal(st.opening, 150000);
  assert.equal(st.closing, 150000);
  assert.equal(st.count, 0);
  assert.equal(st.beforeCount, 1);
});

test('the same day reads oldest first, and an account he has not picked shows nothing', () => {
  const rows = [
    row({ id: 'late', date: '2026-12-02', timestamp: '2026-12-02T18:00:00.000Z', cents: 1000 }),
    row({ id: 'early', date: '2026-12-02', timestamp: '2026-12-02T07:00:00.000Z', cents: 2000 }),
  ];
  assert.deepEqual(statementFor({ account: 'الخزنة', opening: 0, rows }).movements.map(m => m.id), ['early', 'late']);
  const none = statementFor({ account: '', opening: 0, rows });
  assert.deepEqual(none.movements, []);
  assert.equal(none.closing, 0);
});

test('the quick periods are calendar ones, counted in Cairo days', () => {
  assert.equal(monthStart('2026-12-19'), '2026-12-01');
  assert.equal(yearStart('2026-12-19'), '2026-01-01');
  assert.deepEqual(previousMonth('2026-12-19'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(previousMonth('2026-01-05'), { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(previousMonth('2026-03-10'), { from: '2026-02-01', to: '2026-02-28' });
});

test('the exported file holds the statement and is named for its period', () => {
  const rows = [
    row({ id: 'old', date: '2026-11-01', cents: 40000 }),
    row({ id: 'one', date: '2026-12-02', kind: 'out', cents: 12550, source: '', note: 'بوفيه' }),
    row({ id: 'two', date: '2026-12-10', cents: 90000 }),
  ];
  const period = statementFor({ account: 'الخزنة', opening: 100000, rows, from: '2026-12-01', to: '2026-12-31' });
  const wb = ledgerWorkbook({ lang: 'ar', accounts: [{ name: 'الخزنة', opening: 100000, balance: 217450 }], rows, account: 'الخزنة', today: '2026-12-19', filters: { from: '2026-12-01', to: '2026-12-31' }, period });
  assert.match(wb.filename, /^cash-ledger-الخزنة-2026-12-01_2026-12-31-2026-12-19-ar\.xlsx$/);
  assert.equal(wb.mime, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.ok(wb.base64.length > 2000, 'a workbook with two sheets');
  // A filtered list names its own file too, so it is not mistaken for the whole ledger.
  const filtered = ledgerWorkbook({ lang: 'en', accounts: [{ name: 'الخزنة', opening: 100000, balance: 217450 }], rows, account: null, today: '2026-12-19', filters: { kind: 'out' } });
  assert.match(filtered.filename, /^cash-ledger-2026-12-19-en\.xlsx$/);
});

test('every statement, filter and export string exists in both languages', () => {
  for (const prefix of ['statement.', 'filters.', 'export.']) {
    const keys = Object.keys(STRINGS).filter(k => k.startsWith(prefix));
    assert.ok(keys.length >= 3, prefix + ' needs its strings');
    for (const key of keys) assert.ok(STRINGS[key].ar && STRINGS[key].en, key + ' needs both languages');
  }
});
