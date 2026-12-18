// The month-by-month picture of the ledger: what came in and what went out over the last twelve
// months. A plain function over the rows the app already holds, so it works with no network and
// can be tested without a screen.

export const monthKey = day => String(day ?? '').slice(0, 7);

export function shiftMonth(month, delta) {
  const [year, monthNumber] = String(month).split('-').map(Number);
  const moved = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
  return `${moved.getUTCFullYear()}-${String(moved.getUTCMonth() + 1).padStart(2, '0')}`;
}

// Oldest first, ending with the month of `today`. Entries still on the phone are not in the
// server's figures yet, and voided ones never count, so both stay out of the bars.
export function monthlySeries(rows, today, months = 12) {
  const end = monthKey(today);
  const keys = [];
  for (let i = months - 1; i >= 0; i--) keys.push(shiftMonth(end, -i));
  const slots = new Map(keys.map(key => [key, { key, inCents: 0, outCents: 0 }]));
  for (const row of rows || []) {
    if (!row || row.pending || row.voided) continue;
    const slot = slots.get(monthKey(row.date));
    if (!slot || !Number.isSafeInteger(row.cents)) continue;
    if (row.kind === 'in') slot.inCents += row.cents;
    else slot.outCents += row.cents;
  }
  return keys.map(key => slots.get(key));
}

export const seriesTotals = series => (series || []).reduce(
  (sum, month) => ({ inCents: sum.inCents + month.inCents, outCents: sum.outCents + month.outCents }),
  { inCents: 0, outCents: 0 },
);

export const seriesMax = series => Math.max(1, ...(series || []).map(m => Math.max(m.inCents, m.outCents)));

// How tall one bar is, as a percentage of the tallest bar in the chart. A month with a small
// amount still shows a sliver instead of nothing.
export function barHeight(cents, max) {
  if (!cents || cents <= 0) return 0;
  return Math.max(3, Math.round((cents / Math.max(1, max)) * 100));
}
