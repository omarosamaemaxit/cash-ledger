import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { QUEUE_VERSION, readableCache } from './offline.mjs';

// Everything here lives in the app's own storage: the cached ledger, and one file per entry
// waiting to upload (the receipt photos travel inside that file). Nothing here is a session
// token; the token stays in the biometric-protected secure store.
const ROOT = (FileSystem.documentDirectory || FileSystem.cacheDirectory || '') + 'cash-ledger/';
const CACHE_DIR = ROOT + 'cache/';
const QUEUE_DIR = ROOT + 'queue/';
const web = Platform.OS === 'web';

// The browser build is only a demo harness; it has no document directory, so keep the same
// data in localStorage there.
const ls = web && typeof localStorage !== 'undefined' ? localStorage : null;

const quiet = async fn => { try { return await fn(); } catch { return null; } };
async function ensure(dir) {
  if (ls) return;
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
}
// Short, stable name for one server+account pair; the scope is also stored inside the file
// and checked on read, so a name clash can never hand one person another's data.
function tag(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
export const scopeOf = (url, username) => `${url}|${username || ''}`;

export async function readCache(url, username) {
  const scope = scopeOf(url, username);
  const raw = await quiet(async () => {
    if (ls) return ls.getItem('cash-ledger.cache.' + tag(scope));
    const path = CACHE_DIR + tag(scope) + '.json';
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return null;
    return await FileSystem.readAsStringAsync(path);
  });
  if (!raw) return null;
  let record = null;
  try { record = JSON.parse(raw); } catch { return null; }
  return readableCache(record, url, username);
}

export async function writeCache(record) {
  const raw = JSON.stringify(record);
  await quiet(async () => {
    if (ls) { ls.setItem('cash-ledger.cache.' + tag(record.scope), raw); return; }
    await ensure(CACHE_DIR);
    await FileSystem.writeAsStringAsync(CACHE_DIR + tag(record.scope) + '.json', raw);
  });
}

// One file per entry, so a large receipt never rewrites the whole queue.
export async function listQueue(url, username) {
  const scope = scopeOf(url, username);
  const names = await quiet(async () => {
    if (ls) return Object.keys(ls).filter(k => k.startsWith('cash-ledger.queue.'));
    await ensure(QUEUE_DIR);
    return await FileSystem.readDirectoryAsync(QUEUE_DIR);
  });
  const entries = [];
  for (const name of names || []) {
    const raw = await quiet(async () => (ls ? ls.getItem(name) : FileSystem.readAsStringAsync(QUEUE_DIR + name)));
    if (!raw) continue;
    let entry = null;
    try { entry = JSON.parse(raw); } catch { continue; }
    if (!entry || entry.v !== QUEUE_VERSION || entry.scope !== scope) continue;
    entries.push(entry);
  }
  return entries.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

export async function putQueued(entry) {
  const raw = JSON.stringify({ ...entry, v: QUEUE_VERSION });
  const ok = await quiet(async () => {
    if (ls) { ls.setItem('cash-ledger.queue.' + entry.id, raw); return true; }
    await ensure(QUEUE_DIR);
    await FileSystem.writeAsStringAsync(QUEUE_DIR + entry.id + '.json', raw);
    return true;
  });
  return Boolean(ok);
}

export async function dropQueued(id) {
  await quiet(async () => {
    if (ls) { ls.removeItem('cash-ledger.queue.' + id); return; }
    await FileSystem.deleteAsync(QUEUE_DIR + id + '.json', { idempotent: true });
  });
}

export async function clearScope(url, username) {
  const scope = scopeOf(url, username);
  await quiet(async () => {
    if (ls) {
      ls.removeItem('cash-ledger.cache.' + tag(scope));
      for (const k of Object.keys(ls).filter(x => x.startsWith('cash-ledger.queue.'))) {
        try { if (JSON.parse(ls.getItem(k) || 'null')?.scope === scope) ls.removeItem(k); } catch {}
      }
      return;
    }
    await FileSystem.deleteAsync(CACHE_DIR + tag(scope) + '.json', { idempotent: true });
    const names = await quiet(async () => FileSystem.readDirectoryAsync(QUEUE_DIR));
    for (const name of names || []) {
      const raw = await quiet(async () => FileSystem.readAsStringAsync(QUEUE_DIR + name));
      if (!raw) continue;
      try { if (JSON.parse(raw).scope === scope) await FileSystem.deleteAsync(QUEUE_DIR + name, { idempotent: true }); } catch {}
    }
  });
}
