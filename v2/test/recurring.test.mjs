import test from 'node:test';
import assert from 'node:assert/strict';
import { CATCH_UP_MONTHS, dueDay, firstPeriod, lastDayOf, monthAfter, monthOf, planPostings } from '../recurring.mjs';

test('month arithmetic and month length', () => {
  assert.equal(monthOf('2026-12-19'), '2026-12-01');
  assert.equal(monthAfter('2026-12-01'), '2027-01-01');
  assert.equal(monthAfter('2026-01-01', -1), '2025-12-01');
  assert.equal(lastDayOf('2026-02-01'), 28);
  assert.equal(lastDayOf('2028-02-01'), 29);
  assert.equal(lastDayOf('2026-12-01'), 31);
  assert.equal(dueDay('2026-02-01', 31), '2026-02-28');
  assert.equal(dueDay('2026-12-01', 5), '2026-12-05');
});

test('the first month a rule can post into', () => {
  assert.equal(firstPeriod(1, '2026-12-19'), '2027-01-01');
  assert.equal(firstPeriod(19, '2026-12-19'), '2026-12-01');
  assert.equal(firstPeriod(31, '2026-12-31'), '2026-12-01');
});

test('a rule due today posts today, and nothing posts before it was written', () => {
  const rule = { day: 19, createdOn: '2026-12-19', lastPosted: null, active: true };
  assert.deepEqual(planPostings(rule, '2026-12-18'), { due: [], missed: 0 });
  assert.deepEqual(planPostings(rule, '2026-12-19'), { due: [{ period: '2026-12-01', date: '2026-12-19' }], missed: 0 });
  // The day after, it still owes that month's posting — the poster runs on the server, so it can
  // land a few hours late without being lost.
  assert.deepEqual(planPostings(rule, '2026-12-20'), { due: [{ period: '2026-12-01', date: '2026-12-19' }], missed: 0 });
  // Once that month is recorded, the next posting is January.
  assert.deepEqual(planPostings({ ...rule, lastPosted: '2026-12-01' }, '2026-12-20'), { due: [], missed: 0 });
  assert.deepEqual(planPostings({ ...rule, lastPosted: '2026-12-01' }, '2027-01-19'), { due: [{ period: '2027-01-01', date: '2027-01-19' }], missed: 0 });
});

test('a day the month does not have posts on its last day, and the next month is not early', () => {
  const rule = { day: 31, createdOn: '2026-01-31', lastPosted: '2026-01-01', active: true };
  assert.deepEqual(planPostings(rule, '2026-02-27'), { due: [], missed: 0 });
  assert.deepEqual(planPostings(rule, '2026-02-28'), { due: [{ period: '2026-02-01', date: '2026-02-28' }], missed: 0 });
  assert.deepEqual(planPostings({ ...rule, lastPosted: '2026-02-01' }, '2026-03-30'), { due: [], missed: 0 });
});

test('a long outage catches up the open months and lets the closed ones go', () => {
  const rule = { day: 1, createdOn: '2026-01-01', lastPosted: '2026-09-01', active: true };
  const plan = planPostings(rule, '2027-01-10');
  assert.equal(CATCH_UP_MONTHS, 2);
  assert.deepEqual(plan.due, [
    { period: '2026-12-01', date: '2026-12-01' },
    { period: '2027-01-01', date: '2027-01-01' },
  ]);
  // October and November are behind the window: counted, not written into.
  assert.equal(plan.missed, 2);
});

test('a rule that has never posted starts at its first month and catches up only the open ones', () => {
  const plan = planPostings({ day: 5, createdOn: '2026-06-05', lastPosted: null, active: true }, '2026-12-19');
  assert.deepEqual(plan.due.map(item => item.date), ['2026-11-05', '2026-12-05']);
  assert.equal(plan.missed, 5);
});

test('a paused rule owes nothing', () => {
  assert.deepEqual(planPostings({ day: 5, createdOn: '2026-01-01', lastPosted: null, active: false }, '2026-12-19'), { due: [], missed: 0 });
});
