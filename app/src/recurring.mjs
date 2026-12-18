// When a recurring rule posts next. The server does the posting; this only answers the question
// the screen asks, and follows the same three rules the server follows: a day the month does not
// have posts on its last day, a rule never posts before the day it was written, and a month it
// has already posted in is behind it.

const pad = n => String(n).padStart(2, '0');
const monthText = day => String(day).slice(0, 7);

export const monthOf = day => `${monthText(day)}-01`;

export function monthAfter(period, count = 1) {
  const [year, month] = monthText(period).split('-').map(Number);
  const moved = new Date(Date.UTC(year, month - 1 + count, 1));
  return `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-01`;
}

export function lastDayOf(period) {
  const [year, month] = monthText(period).split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export const dueDay = (period, day) => `${monthText(period)}-${pad(Math.min(Number(day) || 1, lastDayOf(period)))}`;

export function firstPeriod(day, createdOn) {
  const start = monthOf(createdOn);
  return dueDay(start, day) < String(createdOn) ? monthAfter(start) : start;
}

export function nextPosting(rule, today) {
  if (!rule || rule.active === false || !today) return '';
  const day = Math.min(31, Math.max(1, Number(rule.day) || 1));
  let period = firstPeriod(day, rule.createdOn || today);
  if (rule.lastPosted) {
    const next = monthAfter(monthOf(rule.lastPosted));
    if (next > period) period = next;
  }
  for (let guard = 0; guard < 24; guard++) {
    const date = dueDay(period, day);
    if (date >= String(today)) return date;
    period = monthAfter(period);
  }
  return '';
}

// What the app sends when a rule is written, checked against the same limits the server holds.
export function validRule({ cents, day, kind, account, source, note }) {
  if (!Number.isSafeInteger(cents) || cents < 1 || cents > 999999999999) return false;
  if (!Number.isInteger(day) || day < 1 || day > 31) return false;
  if (!['in', 'out'].includes(kind)) return false;
  if (!String(account || '').trim()) return false;
  if (String(source || '').length > 100 || String(note || '').length > 500) return false;
  if (kind === 'in' && !String(source || '').trim()) return false;
  if (kind === 'out' && !String(source || '').trim() && !String(note || '').trim()) return false;
  return true;
}
