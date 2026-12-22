import test from 'node:test';
import assert from 'node:assert/strict';
import { dayNumber, daysInMonth, isoDay, longDay, monthGrid, monthTitle, parseDay, shiftMonth, weekdayNames } from '../src/date-picker.mjs';

test('a day string is read as its parts, and anything else is refused', () => {
  assert.deepEqual(parseDay('2026-12-22'), { year: 2026, month: 11, day: 22 });
  assert.deepEqual(parseDay('2024-02-29'), { year: 2024, month: 1, day: 29 });
  assert.equal(parseDay('2026-02-29'), null);
  assert.equal(parseDay('2026-13-01'), null);
  assert.equal(parseDay('2026-12-00'), null);
  assert.equal(parseDay(''), null);
  assert.equal(parseDay(undefined), null);
  assert.equal(parseDay('22/12/2026'), null);
});

test('months know their own length, leap years included', () => {
  assert.equal(daysInMonth(2026, 0), 31);
  assert.equal(daysInMonth(2026, 1), 28);
  assert.equal(daysInMonth(2024, 1), 29);
  assert.equal(daysInMonth(2026, 3), 30);
  assert.equal(daysInMonth(2000, 1), 29);
  assert.equal(daysInMonth(1900, 1), 28);
});

test('paging a month carries the year when it rolls over', () => {
  assert.deepEqual(shiftMonth(2026, 0, -1), { year: 2025, month: 11 });
  assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth(2026, 5, 0), { year: 2026, month: 5 });
});

test('the grid starts on the first day of the week and always holds six weeks', () => {
  // December 2026 starts on a Tuesday, so a Sunday-first grid opens with two blank cells.
  const december = monthGrid(2026, 11, 0);
  assert.equal(december.length, 42);
  assert.equal(december[0], null);
  assert.equal(december[1], null);
  assert.deepEqual(december[2], { day: 1, iso: '2026-12-01' });
  assert.deepEqual(december[32], { day: 31, iso: '2026-12-31' });
  assert.equal(december[33], null);
  // A month that starts on the first column needs no blanks at all.
  const february = monthGrid(2026, 1, 0);
  assert.deepEqual(february[0], { day: 1, iso: '2026-02-01' });
  // Monday-first shifts every day one column along.
  const monday = monthGrid(2026, 11, 1);
  assert.deepEqual(monday[1], { day: 1, iso: '2026-12-01' });
});

test('the grid holds every day of the month exactly once, in order', () => {
  for (const [year, month] of [[2026, 1], [2024, 1], [2026, 11], [2027, 0]]) {
    const days = monthGrid(year, month, 0).filter(Boolean).map(cell => cell.day);
    assert.equal(days.length, daysInMonth(year, month));
    assert.deepEqual(days, Array.from({ length: days.length }, (_, i) => i + 1));
    assert.equal(days[0], 1);
  }
});

test('days are written the way each language writes them', () => {
  assert.equal(isoDay(2026, 0, 5), '2026-01-05');
  assert.equal(dayNumber(7, 'en'), '7');
  assert.equal(dayNumber(7, 'ar'), '٧');
  assert.match(longDay('2026-12-22', 'en'), /22 December 2026/);
  assert.match(longDay('2026-12-22', 'ar'), /ديسمبر/);
  assert.equal(longDay('nonsense', 'en'), '');
  assert.equal(weekdayNames('en', 0).length, 7);
  assert.match(monthTitle(2026, 11, 'en'), /December 2026/);
  assert.match(monthTitle(2026, 11, 'ar'), /ديسمبر/);
});
