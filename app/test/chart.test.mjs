import test from 'node:test';
import assert from 'node:assert/strict';
import { barHeight, monthlySeries, seriesMax, seriesTotals, shiftMonth } from '../src/chart.mjs';

const row = (date, kind, cents, extra = {}) => ({ date, kind, cents, account: 'الخزنة', ...extra });

test('twelve months ending with this month, oldest first', () => {
  const series = monthlySeries([], '2026-12-19', 12);
  assert.equal(series.length, 12);
  assert.equal(series[0].key, '2026-01');
  assert.equal(series.at(-1).key, '2026-12');
  assert.deepEqual(series[0], { key: '2026-01', inCents: 0, outCents: 0 });
});

test('the months cross a year boundary without losing one', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  const series = monthlySeries([], '2027-02-01', 12);
  assert.deepEqual(series.map(m => m.key), ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08',
    '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
});

test('money in and money out land in their own month', () => {
  const series = monthlySeries([
    row('2026-12-01', 'in', 150000),
    row('2026-12-18', 'out', 25000),
    row('2026-11-30', 'out', 5000),
  ], '2026-12-19');
  const december = series.at(-1), november = series.at(-2);
  assert.equal(december.inCents, 150000);
  assert.equal(december.outCents, 25000);
  assert.equal(november.outCents, 5000);
  assert.equal(november.inCents, 0);
});

test('entries still on the phone, voided ones, and anything older than the window stay out', () => {
  const series = monthlySeries([
    row('2026-12-10', 'in', 1000, { pending: true }),
    row('2026-12-11', 'in', 1000, { voided: true }),
    row('2025-12-11', 'in', 1000),
    row('2026-12-12', 'in', 700),
  ], '2026-12-19');
  assert.equal(series.at(-1).inCents, 700);
  assert.equal(seriesTotals(series).inCents, 700);
});

test('bars scale to the tallest month, and a tiny month still shows', () => {
  const series = monthlySeries([row('2026-12-01', 'in', 100000), row('2026-11-01', 'out', 1000)], '2026-12-19');
  const max = seriesMax(series);
  assert.equal(max, 100000);
  assert.equal(barHeight(100000, max), 100);
  assert.equal(barHeight(50000, max), 50);
  assert.ok(barHeight(1, max) >= 3);
  assert.equal(barHeight(0, max), 0);
  assert.equal(seriesMax([]), 1);
});

test('totals add the whole year, not only the last month', () => {
  const series = monthlySeries([row('2026-01-05', 'in', 300), row('2026-12-05', 'out', 200)], '2026-12-19');
  assert.deepEqual(seriesTotals(series), { inCents: 300, outCents: 200 });
});
