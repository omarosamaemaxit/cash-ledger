// Calendar arithmetic for the date field, kept out of the component so it can be checked on its
// own. Days are plain 'YYYY-MM-DD' strings, the same shape the server stores and the lists show.

const pad = n => String(n).padStart(2, '0');

export const isoDay = (year, month, day) => `${year}-${pad(month + 1)}-${pad(day)}`;

// A day string as its parts, or null when it is not one. Month is 0-based, like Date's.
export function parseDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]) - 1, day = Number(match[3]);
  if (month < 0 || month > 11 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

// 28, 29, 30 or 31 for the month, leap years included.
export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

// The month before or after, carrying the year when it rolls over.
export function shiftMonth(year, month, delta) {
  const at = new Date(Date.UTC(year, month + delta, 1));
  return { year: at.getUTCFullYear(), month: at.getUTCMonth() };
}

// The month as the calendar draws it: whole weeks, from the first day of the week, with the days
// that belong to the next or previous month left empty. Weeks are six rows so the card never
// changes height as the person pages through the months.
export function monthGrid(year, month, firstDay = 0) {
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() - firstDay + 7) % 7;
  const total = daysInMonth(year, month);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const day = i - lead + 1;
    cells.push(day >= 1 && day <= total ? { day, iso: isoDay(year, month, day) } : null);
  }
  return cells;
}

// The seven weekday names, starting from the day the calendar starts on.
export function weekdayNames(lang, firstDay = 0) {
  const format = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'short', timeZone: 'UTC' });
  // 2024-01-07 was a Sunday, which makes the offset arithmetic plain.
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(Date.UTC(2024, 0, 7 + ((firstDay + i) % 7)))));
}

export function monthTitle(year, month, lang) {
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(Date.UTC(year, month, 1)));
  } catch {
    return `${year}-${pad(month + 1)}`;
  }
}

// The day as a person reads it in a sentence, e.g. "22 ديسمبر 2026".
export function longDay(iso, lang) {
  const parts = parseDay(iso);
  if (!parts) return '';
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(Date.UTC(parts.year, parts.month, parts.day)));
  } catch {
    return iso;
  }
}

// The day number as the language writes numbers: Arabic-Indic digits in Arabic, as the amounts are.
export function dayNumber(day, lang) {
  try {
    return new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { useGrouping: false }).format(day);
  } catch {
    return String(day);
  }
}
