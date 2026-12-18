// The statement for a period and the filters on the entries list. Both are plain functions over
// what the app already holds, so the same numbers come out with or without a network, and they
// can be tested without a screen or a server.
import { parseCents } from './contract.mjs';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = value => typeof value === 'string' && DAY.test(value);
// A day as typed, or nothing: an unreadable date in a filter means "no bound", never a guess.
export const dayOr = (value, fallback = '') => (isDay(value) ? value : fallback);

export const signedCents = row => (row && row.kind === 'in' ? row.cents : -(row ? row.cents : 0));

// Text compared the way a person searches it: same letters, whatever the case or the Arabic
// marks that change the shape of a word but not what it says.
export function foldText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

export const emptyFilters = () => ({ from: '', to: '', account: '', kind: '', min: '', max: '', words: '' });

// Whether anything narrows the ledger. The account is counted, because it is one of the filters
// on the entries list; callers that only care about the other fields pass an empty account.
export const hasFilters = filters => {
  const f = filters || {};
  return Boolean(
    dayOr(f.from) || dayOr(f.to) || String(f.account || '') || (f.kind === 'in' || f.kind === 'out') ||
    String(f.min ?? '') !== '' || String(f.max ?? '') !== '' || String(f.words || '').trim(),
  );
};

const bound = value => {
  const text = String(value ?? '').trim();
  if (!text) return null;
  return parseCents(text);
};

// One pass over the entries for every filter he sets. An empty or unreadable value leaves that
// filter out instead of silently matching nothing.
export function filterRows(rows, filters) {
  const f = { ...emptyFilters(), ...(filters || {}) };
  const from = dayOr(f.from), to = dayOr(f.to);
  const min = bound(f.min), max = bound(f.max);
  const words = foldText(f.words);
  const kind = f.kind === 'in' || f.kind === 'out' ? f.kind : '';
  const account = String(f.account || '');
  return (rows || []).filter(row => {
    if (!row) return false;
    const date = String(row.date || '');
    if (from && date < from) return false;
    if (to && date > to) return false;
    if (account && row.account !== account) return false;
    if (kind && row.kind !== kind) return false;
    if (min !== null && !(row.cents >= min)) return false;
    if (max !== null && !(row.cents <= max)) return false;
    if (words && !foldText([row.note, row.source, row.account].filter(Boolean).join(' ')).includes(words)) return false;
    return true;
  });
}

export function filterTotals(rows) {
  let inCents = 0, outCents = 0;
  for (const row of rows || []) {
    if (!row) continue;
    if (row.kind === 'in') inCents += row.cents;
    else outCents += row.cents;
  }
  return { count: (rows || []).length, inCents, outCents, net: inCents - outCents };
}

const chronological = rows => rows.slice().sort((a, b) =>
  String(a.date || '').localeCompare(String(b.date || '')) ||
  String(a.timestamp || '').localeCompare(String(b.timestamp || '')));

// What the statement shows: the balance the account started the period with, the entries inside
// it oldest first with the balance after each one, and the balance it ended with. The opening is
// the account's own opening balance plus everything recorded before the period started, which is
// the same arithmetic the server uses for the current balance.
export function statementFor({ account, opening, rows, from, to } = {}) {
  const name = typeof account === 'string' ? account : '';
  const start = dayOr(from), end = dayOr(to);
  const mine = chronological((rows || []).filter(row => row && !row.pending && row.account === name));
  const before = mine.filter(row => start && String(row.date || '') < start);
  const inside = mine.filter(row => (!start || String(row.date || '') >= start) && (!end || String(row.date || '') <= end));
  const openingCents = opening == null ? null : opening + before.reduce((n, row) => n + signedCents(row), 0);
  let running = openingCents;
  const movements = inside.map(row => {
    if (running !== null) running += signedCents(row);
    return { ...row, running };
  });
  const totals = filterTotals(inside);
  return {
    account: name, from: start, to: end,
    opening: openingCents, closing: running,
    inCents: totals.inCents, outCents: totals.outCents, net: totals.net,
    count: inside.length, beforeCount: before.length,
    movements,
  };
}

// The periods worth one tap: this month, last month, this year, everything recorded.
export const monthStart = day => `${String(day).slice(0, 7)}-01`;
export const yearStart = day => `${String(day).slice(0, 4)}-01-01`;
export function previousMonth(day) {
  const year = Number(String(day).slice(0, 4)), month = Number(String(day).slice(5, 7));
  const prevYear = month === 1 ? year - 1 : year, prevMonth = month === 1 ? 12 : month - 1;
  const last = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
  const stamp = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
  return { from: `${stamp}-01`, to: `${stamp}-${String(last).padStart(2, '0')}` };
}
