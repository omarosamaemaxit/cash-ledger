// Offline rules, kept apart from storage and screens so they can be tested on their own.
// A queued entry is a full copy of what the person recorded, carrying the same id the app
// would have sent: the server treats a repeated id from the same account as a duplicate
// success, so a retry can never record the same entry twice.
import { newest } from './contract.mjs';

export const QUEUE_VERSION = 1;

// Failures that mean "the phone could not reach the server", not "the server said no".
const NETWORK = new Set(['OFFLINE', 'TIMEOUT']);
// Failures worth retrying as they are, without asking the person to change anything.
const TRANSIENT = new Set(['INTERNAL_ERROR', 'BUSY', 'WRITES_DISABLED', 'REQUEST_ERROR']);

export function failureKind(code) {
  if (NETWORK.has(code)) return 'network';
  if (code === 'AUTH_REQUIRED') return 'auth';
  if (TRANSIENT.has(code)) return 'transient';
  return 'rejected';
}

export const isNetworkFailure = code => failureKind(code) === 'network';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// What the person typed, checked against the same limits the server enforces, so a queued
// entry that can never be accepted is caught here instead of failing on every retry.
export function validEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (typeof entry.id !== 'string' || !/^[0-9a-f-]{32,36}$/.test(entry.id)) return false;
  if (!Number.isSafeInteger(entry.cents) || entry.cents <= 0 || entry.cents > 999999999999) return false;
  if (typeof entry.date !== 'string' || !DAY.test(entry.date)) return false;
  if (!['in', 'out'].includes(entry.kind)) return false;
  if (typeof entry.account !== 'string' || !entry.account.trim()) return false;
  if (typeof entry.note !== 'string' || entry.note.length > 500) return false;
  // Money out needs a reason from the expense list or a note; money in always needs a source.
  if (entry.kind === 'out' && !entry.note.trim() && !String(entry.source || '').trim()) return false;
  if (!Array.isArray(entry.images) || entry.images.length > 4) return false;
  if (entry.kind === 'in' && entry.images.length) return false;
  if (String(entry.source || '').length > 100) return false;
  if (entry.kind === 'in' && !String(entry.source || '').trim()) return false;
  return true;
}

export function newEntry({ id, date, kind, cents, account, source, note, images, createdAt }) {
  return {
    v: QUEUE_VERSION, id, date, kind, cents,
    account: String(account || '').trim(),
    source: String(source || '').trim(),
    note: String(note || ''),
    images: kind === 'out' ? (images || []) : [],
    createdAt: createdAt || new Date().toISOString(),
    state: 'queued', error: '',
  };
}

export const payloadOf = entry => ({
  id: entry.id, date: entry.date, kind: entry.kind, cents: entry.cents,
  account: entry.account, source: String(entry.source || '').trim(),
  note: entry.note || '', images: entry.kind === 'out' ? entry.images || [] : [],
});

// A queued entry looks like a server row, so the list, the account screen and the Excel
// export can show it beside the synced ones without special cases.
export function queuedRow(entry) {
  return {
    id: entry.id, date: entry.date, kind: entry.kind, cents: entry.cents,
    account: entry.account, source: entry.source || '', note: entry.note || '',
    by: '', timestamp: entry.createdAt, receipts: (entry.images || []).length,
    voided: false, pending: true,
    rejected: entry.state === 'rejected' ? entry.error || 'REQUEST_ERROR' : '',
  };
}

// Server rows win when both sides carry the same id: the entry already landed.
export function mergeRows(rows, queue) {
  const known = new Set((rows || []).map(r => r && r.id).filter(Boolean));
  const extra = (queue || []).filter(e => e && e.id && !known.has(e.id)).map(queuedRow);
  return newest([...(rows || []), ...extra]);
}

export const pendingEntries = queue => (queue || []).filter(e => e && e.state !== 'rejected');
export const rejectedEntries = queue => (queue || []).filter(e => e && e.state === 'rejected');

// What the balance would be once everything waiting has uploaded. Never shown as the balance
// itself: the balance stays the server's number from the last sync.
export function pendingNet(queue, account) {
  return pendingEntries(queue)
    .filter(e => !account || e.account === account)
    .reduce((n, e) => n + (e.kind === 'in' ? e.cents : -e.cents), 0);
}

// Oldest first, so entries land in the order they were recorded.
export function uploadOrder(queue) {
  return pendingEntries(queue)
    .filter(e => validEntry(e))
    .slice()
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.id).localeCompare(String(b.id)));
}

// An entry the person left in a state the server can never accept: kept, explained, editable.
export function rejectEntry(entry, code) {
  return { ...entry, state: 'rejected', error: code || 'REQUEST_ERROR' };
}

export function requeueEntry(entry) {
  return { ...entry, state: 'queued', error: '' };
}

export function queueSummary(queue) {
  const pending = pendingEntries(queue);
  return {
    pending: pending.length,
    rejected: rejectedEntries(queue).length,
    net: pendingNet(queue),
  };
}

// The cache holds exactly what the last successful sync returned, plus who it belongs to.
export function cacheRecord({ url, who, data, savedAt }) {
  return { v: QUEUE_VERSION, scope: `${url}|${who?.username || ''}`, savedAt, who: who ? { name: who.name, username: who.username, role: who.role } : null, data };
}

export function readableCache(record, url, username) {
  if (!record || record.v !== QUEUE_VERSION) return null;
  if (record.scope !== `${url}|${username || ''}`) return null;
  if (!record.data || !Array.isArray(record.data.accounts) || !Array.isArray(record.data.rows)) return null;
  return record;
}
