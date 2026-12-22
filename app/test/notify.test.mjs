import test from 'node:test';
import assert from 'node:assert/strict';
import { freshSince, newestId } from '../src/notify.mjs';
import { STRINGS } from '../src/strings.js';

const row = (id, seen = false) => ({ id, seen, actor: 'مروان', action: 'add', kind: 'out', cents: 50000, account: 'الخزنة' });

test('the newest id is what the next check compares against', () => {
  assert.equal(newestId([]), 0);
  assert.equal(newestId(null), 0);
  assert.equal(newestId([row(7), row(9), row(8)]), 9);
  // A server that sends the id as a string still yields a number to compare.
  assert.equal(newestId([{ id: '12' }, { id: 3 }]), 12);
  assert.equal(newestId([{ id: 'x' }, {}]), 0);
});

test('only a row newer than the one already known is announced', () => {
  const items = [row(9), row(8), row(7)];
  // Until the first answer comes back there is no baseline, so nothing is announced yet.
  assert.equal(freshSince(-1, items), null);
  assert.equal(freshSince(undefined, items), null);
  // An empty list is a baseline too: the first entry recorded afterwards is news.
  assert.equal(freshSince(0, items).id, 9);
  assert.equal(freshSince(0, []), null);
  assert.equal(freshSince(9, items), null);
  assert.equal(freshSince(7, items).id, 9);
  assert.equal(freshSince(8, items).id, 9);
  assert.equal(freshSince(3, []), null);
  assert.equal(freshSince(3, null), null);
});

test('every notification string exists in both languages', () => {
  const keys = Object.keys(STRINGS).filter(key => key.startsWith('notes.'));
  assert.ok(keys.length >= 10, 'the notifications screen needs its strings');
  for (const key of keys) assert.ok(STRINGS[key].ar && STRINGS[key].en, key + ' needs both languages');
});
