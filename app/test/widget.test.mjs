import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshotFor, snapshotForToday, todayTotals, widgetAmount, widgetEmpty } from '../src/widget.mjs';

const row = (date, kind, cents, extra = {}) => ({ date, kind, cents, account: 'الخزنة', ...extra });

test('only today counts, and money in and out stay apart', () => {
  const totals = todayTotals([
    row('2026-12-19', 'in', 150000),
    row('2026-12-19', 'out', 25000),
    row('2026-12-18', 'in', 999999),
    row('2026-12-19', 'out', 5000),
  ], '2026-12-19');
  assert.deepEqual(totals, { inCents: 150000, outCents: 30000 });
});

test('an entry still waiting on the phone is part of today', () => {
  const totals = todayTotals([row('2026-12-19', 'out', 1200, { pending: true })], '2026-12-19');
  assert.equal(totals.outCents, 1200);
});

test('an entry the server refused is not', () => {
  const totals = todayTotals([row('2026-12-19', 'out', 1200, { pending: true, rejected: 'INVALID_TRANSACTION' })], '2026-12-19');
  assert.equal(totals.outCents, 0);
});

test('a snapshot carries the day it was taken', () => {
  const snapshot = snapshotFor({ rows: [row('2026-12-19', 'in', 5000)], today: '2026-12-19', lang: 'ar', accent: 'teal' });
  assert.equal(snapshot.date, '2026-12-19');
  assert.equal(snapshot.inCents, 5000);
  assert.equal(snapshot.outCents, 0);
  assert.equal(snapshot.lang, 'ar');
  assert.equal(snapshot.accent, 'teal');
});

test("yesterday's takings never pass for today's", () => {
  const stored = snapshotFor({ rows: [row('2026-12-18', 'in', 700000), row('2026-12-18', 'out', 100000)], today: '2026-12-18', lang: 'ar', accent: 'deep' });
  const today = snapshotForToday(stored, '2026-12-19');
  assert.equal(today.date, '2026-12-19');
  assert.equal(today.inCents, 0);
  assert.equal(today.outCents, 0);
  // The same snapshot on its own day keeps its numbers.
  assert.equal(snapshotForToday(stored, '2026-12-18').inCents, 700000);
});

test('a missing or broken snapshot still renders a widget', () => {
  for (const bad of [null, undefined, {}, { date: '2026-12-19' }, { date: '2026-12-19', inCents: 'x' }]) {
    const snapshot = snapshotForToday(bad, '2026-12-19');
    assert.equal(snapshot.date, '2026-12-19');
    assert.equal(snapshot.inCents, 0);
    assert.equal(snapshot.outCents, 0);
    assert.equal(snapshot.lang, 'ar');
    assert.equal(snapshot.accent, 'deep');
  }
});

test('amounts stay short: pennies only when there are some', () => {
  assert.equal(widgetAmount(150000, 'en'), '1,500');
  assert.equal(widgetAmount(150050, 'en'), '1,500.5');
  assert.equal(widgetAmount(150055, 'en'), '1,500.55');
  assert.equal(widgetAmount(0, 'en'), '0');
  assert.equal(widgetAmount(null, 'en'), '0');
  assert.equal(widgetAmount(150000, 'ar'), '١٬٥٠٠');
});

test('a day with nothing on it is its own state, not two zeros', () => {
  assert.equal(widgetEmpty({ inCents: 0, outCents: 0 }), true);
  assert.equal(widgetEmpty({ inCents: 0, outCents: 30000 }), false);
  assert.equal(widgetEmpty({ inCents: 30000, outCents: 0 }), false);
});
