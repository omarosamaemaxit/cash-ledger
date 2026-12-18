import test from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS } from '../src/strings.js';
import {
  cacheRecord, failureKind, isNetworkFailure, mergeRows, newEntry, payloadOf,
  pendingNet, queueSummary, readableCache, requeueEntry, uploadOrder, validEntry,
} from '../src/offline.mjs';

const entry = (over = {}) => newEntry({
  id: '3f1c9a52-8f6e-4f4b-9a1e-5b2c7d8e9f01', date: '2026-12-18', kind: 'out', cents: 12550,
  account: 'الخزنة', source: '', note: 'بوفيه', images: ['/9j/AA=='], createdAt: '2026-12-18T20:00:00.000Z', ...over,
});
const row = (over = {}) => ({
  id: '0b7d6f2e-1c3a-4d5e-8f90-112233445566', date: '2026-12-17', kind: 'in', cents: 50000,
  account: 'الخزنة', source: 'مبيعات', note: '', by: 'عمر', timestamp: '2026-12-17T09:00:00.000Z',
  receipts: 0, voided: false, ...over,
});

test('a queued entry is checked against the same limits the server enforces', () => {
  assert.equal(validEntry(entry()), true);
  assert.equal(validEntry(entry({ cents: 0 })), false);
  assert.equal(validEntry(entry({ date: '18-12-2026' })), false);
  assert.equal(validEntry(entry({ kind: 'sideways' })), false);
  assert.equal(validEntry(entry({ account: '  ' })), false);
  assert.equal(validEntry(entry({ note: '  ' })), false, 'money out needs a note or a reason');
  assert.equal(validEntry(entry({ note: '  ', source: 'بوفيه' })), true, 'a reason from the expense list stands in for the note');
  assert.equal(validEntry(entry({ source: 'x'.repeat(101) })), false, 'a reason is no longer than the list allows');
  assert.equal(validEntry(entry({ images: ['a', 'b', 'c', 'd', 'e'] })), false);
  assert.equal(validEntry(entry({ id: 'not-an-id' })), false);
  assert.equal(validEntry(entry({ kind: 'in', source: '' })), false, 'money in needs a source');
});

test('an entry keeps the shape the server accepts and drops what does not apply', () => {
  const outgoing = newEntry({ id: '3f1c9a52-8f6e-4f4b-9a1e-5b2c7d8e9f01', date: '2026-12-18', kind: 'out', cents: 100, account: 'A', source: 'بوفيه', note: '', images: ['/9j/AA=='] });
  assert.equal(outgoing.source, 'بوفيه', 'money out keeps the reason it was given');
  assert.deepEqual(payloadOf(outgoing), { id: outgoing.id, date: '2026-12-18', kind: 'out', cents: 100, account: 'A', source: 'بوفيه', note: '', images: ['/9j/AA=='] });
  const incoming = newEntry({ id: '3f1c9a52-8f6e-4f4b-9a1e-5b2c7d8e9f02', date: '2026-12-18', kind: 'in', cents: 100, account: 'A', source: 'بيع', note: '', images: ['/9j/AA=='] });
  assert.deepEqual(incoming.images, []);
  assert.equal(incoming.source, 'بيع');
  // Switching the direction on an entry being edited must not carry a label into the other list.
  assert.equal(payloadOf({ ...outgoing, kind: 'in', source: '' }).source, '');
});

test('queued entries show in the list and the same id is never listed twice', () => {
  const queued = entry();
  const merged = mergeRows([row()], [queued]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, queued.id, 'newest first');
  assert.equal(merged[0].pending, true);
  assert.equal(merged[0].receipts, 1);
  assert.equal(mergeRows([row({ id: queued.id })], [queued]).length, 1, 'the entry already landed');
});

test('the waiting total is a separate number, never the balance itself', () => {
  const queue = [entry({ cents: 12550 }), entry({ id: '3f1c9a52-8f6e-4f4b-9a1e-5b2c7d8e9f02', kind: 'in', cents: 40000, note: '', source: 'بيع', images: [] })];
  assert.equal(pendingNet(queue), 27450);
  assert.equal(pendingNet(queue, 'حساب تاني'), 0);
  const rejected = [{ ...entry({ id: '3f1c9a52-8f6e-4f4b-9a1e-5b2c7d8e9f03' }), state: 'rejected', error: 'INVALID_TRANSACTION' }];
  assert.equal(pendingNet(rejected), 0, 'a refused entry is not counted as on its way');
  assert.deepEqual(queueSummary([...queue, ...rejected]), { pending: 2, rejected: 1, net: 27450 });
});

test('uploads go oldest first and refused entries are left for a person', () => {
  const older = entry({ id: '3f1c9a52-8f6e-4f4b-9a1e-5b2c7d8e9f04', createdAt: '2026-12-18T18:00:00.000Z' });
  const newer = entry({ id: '3f1c9a52-8f6e-4f4b-9a1e-5b2c7d8e9f05', createdAt: '2026-12-18T21:00:00.000Z' });
  const refused = { ...entry({ id: '3f1c9a52-8f6e-4f4b-9a1e-5b2c7d8e9f06' }), state: 'rejected', error: 'ROLE_READ_ONLY' };
  assert.deepEqual(uploadOrder([newer, refused, older]).map(e => e.id), [older.id, newer.id]);
  assert.equal(requeueEntry(refused).state, 'queued');
  assert.equal(requeueEntry(refused).error, '');
});

test('failures are sorted into retry later, sign in again, or a person has to fix it', () => {
  assert.equal(failureKind('OFFLINE'), 'network');
  assert.equal(failureKind('TIMEOUT'), 'network');
  assert.equal(isNetworkFailure('OFFLINE'), true);
  assert.equal(failureKind('AUTH_REQUIRED'), 'auth');
  assert.equal(failureKind('INTERNAL_ERROR'), 'transient');
  assert.equal(failureKind('WRITES_DISABLED'), 'transient');
  assert.equal(failureKind('INVALID_TRANSACTION'), 'rejected');
  assert.equal(failureKind('INVALID_ACCOUNT_OR_SOURCE'), 'rejected');
  assert.equal(failureKind('ROLE_READ_ONLY'), 'rejected');
});

test('a cached copy only opens for the server and account it was saved for', () => {
  const data = { accounts: [{ name: 'الخزنة', balance: 100 }], rows: [row()], total: 100, sources: ['بيع'] };
  const record = cacheRecord({ url: 'https://ledger.example', who: { name: 'عمر', username: 'omar', role: 'owner' }, data, savedAt: '2026-12-18T20:00:00.000Z' });
  assert.equal(readableCache(record, 'https://ledger.example', 'omar').data.rows.length, 1);
  assert.equal(readableCache(record, 'https://ledger.example', 'someone-else'), null);
  assert.equal(readableCache(record, 'https://other.example', 'omar'), null);
  assert.equal(readableCache({ ...record, v: 99 }, 'https://ledger.example', 'omar'), null);
  assert.equal(readableCache({ v: 1, scope: 'https://ledger.example|omar', data: { accounts: [] } }, 'https://ledger.example', 'omar'), null);
  assert.deepEqual(record.who, { name: 'عمر', username: 'omar', role: 'owner' });
});

test('every offline string exists in both languages', () => {
  const keys = Object.keys(STRINGS).filter(k => k.startsWith('offline.'));
  assert.ok(keys.length >= 15);
  for (const key of keys) {
    assert.ok(STRINGS[key].ar && STRINGS[key].en, key + ' needs both languages');
  }
});
