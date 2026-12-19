// The numbers the home-screen widget shows, kept apart from the screens and from storage so
// they can be tested on their own. The widget shows what was recorded for today, including
// entries still waiting on the phone: those are already in the ledger the person sees.
export const WIDGET_VERSION = 1;

export function todayTotals(rows, today) {
  let inCents = 0, outCents = 0;
  for (const row of rows || []) {
    if (!row || row.date !== today || row.rejected) continue;
    if (row.kind === 'in') inCents += row.cents || 0;
    else if (row.kind === 'out') outCents += row.cents || 0;
  }
  return { inCents, outCents };
}

export function snapshotFor({ rows, today, lang, accent }) {
  const { inCents, outCents } = todayTotals(rows, today);
  return {
    v: WIDGET_VERSION, date: today, inCents, outCents,
    lang: lang === 'en' ? 'en' : 'ar',
    accent: accent || 'deep',
    updatedAt: new Date().toISOString(),
  };
}

// The copy on the phone outlives the day it was written. A snapshot from an earlier day must
// never pass yesterday's takings off as today's, so it comes back with both totals at zero.
export function snapshotForToday(snapshot, today) {
  const stored = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const sameDay = stored.date === today;
  return {
    v: WIDGET_VERSION, date: today,
    inCents: sameDay && Number.isFinite(stored.inCents) ? stored.inCents : 0,
    outCents: sameDay && Number.isFinite(stored.outCents) ? stored.outCents : 0,
    lang: stored.lang === 'en' ? 'en' : 'ar',
    accent: typeof stored.accent === 'string' && stored.accent ? stored.accent : 'deep',
    updatedAt: stored.updatedAt || '',
  };
}

// The same digits and grouping the app uses, with the pennies only when there are some: the
// widget has a quarter of a screen for two of these, and a trailing ".00" costs space for
// nothing. The unit is left off — the app has only ever had one.
export function widgetAmount(cents, lang) {
  const value = (Number.isFinite(cents) ? cents : 0) / 100;
  try {
    return new Intl.NumberFormat(lang === 'en' ? 'en-EG' : 'ar-EG', {
      minimumFractionDigits: 0, maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return String(Math.round(value * 100) / 100);
  }
}

// Nothing recorded yet is its own state: two zeros at this size read as specks, and "nothing
// today" is what the person actually wants to know.
export const widgetEmpty = snapshot => !snapshot.inCents && !snapshot.outCents;
