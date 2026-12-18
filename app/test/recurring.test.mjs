import test from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS } from '../src/strings.js';
import { dueDay, firstPeriod, lastDayOf, nextPosting, validRule } from '../src/recurring.mjs';

test('a month that has no such day uses its last day', () => {
  assert.equal(dueDay('2026-02-01', 31), '2026-02-28');
  assert.equal(dueDay('2028-02-01', 31), '2028-02-29');
  assert.equal(dueDay('2026-04-01', 31), '2026-04-30');
  assert.equal(dueDay('2026-12-01', 31), '2026-12-31');
  assert.equal(lastDayOf('2026-02-01'), 28);
});

test('a rule never posts before the day it was written', () => {
  // Written on the 19th for the 5th: the first posting is next month, not this one.
  assert.equal(firstPeriod(5, '2026-12-19'), '2027-01-01');
  assert.equal(firstPeriod(19, '2026-12-19'), '2026-12-01');
  assert.equal(firstPeriod(25, '2026-12-19'), '2026-12-01');
});

test('the next posting is today when it is due, and next month once it has posted', () => {
  const rule = { day: 19, createdOn: '2026-12-19', active: true };
  assert.equal(nextPosting(rule, '2026-12-19'), '2026-12-19');
  assert.equal(nextPosting(rule, '2026-12-20'), '2027-01-19');
  assert.equal(nextPosting({ ...rule, lastPosted: '2026-12-01' }, '2026-12-20'), '2027-01-19');
  assert.equal(nextPosting({ day: 31, createdOn: '2026-12-01', active: true }, '2026-12-31'), '2026-12-31');
  assert.equal(nextPosting({ day: 31, createdOn: '2026-12-01', active: true }, '2027-01-01'), '2027-01-31');
  assert.equal(nextPosting({ day: 31, createdOn: '2027-01-01', active: true }, '2027-02-01'), '2027-02-28');
});

test('a paused rule has no next posting', () => {
  assert.equal(nextPosting({ day: 5, createdOn: '2026-12-01', active: false }, '2026-12-19'), '');
  assert.equal(nextPosting(null, '2026-12-19'), '');
});

test('a rule carries the same limits as an entry', () => {
  const ok = { cents: 1000, day: 5, kind: 'out', account: 'الخزنة', source: 'إيجار', note: '' };
  assert.equal(validRule(ok), true);
  assert.equal(validRule({ ...ok, cents: 0 }), false);
  assert.equal(validRule({ ...ok, day: 32 }), false);
  assert.equal(validRule({ ...ok, day: 0 }), false);
  assert.equal(validRule({ ...ok, account: '  ' }), false);
  assert.equal(validRule({ ...ok, kind: 'sideways' }), false);
  // Money in needs a source; money out needs a reason or a note.
  assert.equal(validRule({ ...ok, kind: 'in', source: '' }), false);
  assert.equal(validRule({ ...ok, kind: 'out', source: '', note: 'بوفيه' }), true);
  assert.equal(validRule({ ...ok, kind: 'out', source: '', note: '' }), false);
});

test('every string the new screens use exists in both languages', () => {
  for (const prefix of ['chart.', 'recurring.', 'pdf.']) {
    const keys = Object.keys(STRINGS).filter(k => k.startsWith(prefix));
    assert.ok(keys.length > 0, prefix + ' has no strings');
    for (const key of keys) assert.ok(STRINGS[key].ar && STRINGS[key].en, key + ' needs both languages');
  }
  for (const key of ['row.recurring', 'home.recurring', 'home.recurringCount', 'statement.pdf', 'err.INVALID_RULE', 'err.RULE_ACCOUNT_GONE'])
    assert.ok(STRINGS[key] && STRINGS[key].ar && STRINGS[key].en, key + ' needs both languages');
});
