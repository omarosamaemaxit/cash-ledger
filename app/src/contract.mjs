import { STRINGS } from './strings.js';

export const MAX_CENTS = 999999999999;

export class APIError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}
function privateHost(host) {
  return host === 'localhost' || host === '[::1]' || host.endsWith('.local') ||
    /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}
// Turns what a person types into the base URL this app will use. Nothing is compiled in:
// the address always comes from the person, and it is checked before it is stored.
export function parseAddress(raw) {
  let value = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!value) throw new APIError('ADDRESS_EMPTY');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = 'https://' + value;
  let url;
  try { url = new URL(value); } catch { throw new APIError('ADDRESS_INVALID'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new APIError('ADDRESS_INVALID');
  const host = url.hostname.toLowerCase();
  if (!host || !/[a-z0-9]/.test(host) || /[^a-z0-9.\-:\[\]]/.test(host)) throw new APIError('ADDRESS_INVALID');
  const http = url.protocol === 'http:';
  const priv = privateHost(host);
  if (http && !priv) throw new APIError('ADDRESS_INSECURE');
  const path = url.pathname.replace(/\/+$/, '');
  if (path && !/^(\/[A-Za-z0-9._~-]+)+$/.test(path)) throw new APIError('ADDRESS_INVALID');
  return { url: url.origin + path, http, private: priv, allowed: !http || priv };
}
export const baseConfig = raw => parseAddress(raw);
// Asks the address whether it is really our API before the app accepts it.
export async function probeServer(cfg, fetcher = fetch) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9_000);
  const call = async path => {
    let res;
    try { res = await fetcher(cfg.url + path, { signal: ctl.signal, redirect: 'error', headers: { accept: 'application/json' } }); }
    catch (e) { throw new APIError(e?.name === 'AbortError' ? 'ADDRESS_TIMEOUT' : 'ADDRESS_UNREACHABLE'); }
    const body = await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, body };
  };
  try {
    const health = await call('/healthz');
    if (!health.ok || !health.body || health.body.ok !== true) throw new APIError('ADDRESS_NOT_OURS');
    const guard = await call('/v1/auth/session');
    if (guard.status !== 401 || !guard.body || typeof guard.body.code !== 'string') throw new APIError('ADDRESS_NOT_OURS');
    return true;
  } finally { clearTimeout(timer); }
}
// Whether this server still needs its first owner. A server that cannot answer (an older release
// answers 404 here) is treated as one that has users: the sign-in form is the right screen then.
export async function emptyServer(api) {
  try { return (await api.bootstrapStatus())?.needsOwner === true; }
  catch { return false; }
}
// `web` means the browser build. There the session lives in an HttpOnly cookie the page cannot
// read, so no Authorization header is sent: the browser attaches the cookie itself. The two
// headers tell the server which build is calling, and let it refuse a write that did not come
// from this app's own code.
export function apiFor(cfg, fetcher = fetch, { web = false } = {}) {
  const buildHeaders = web ? { 'x-cash-ledger-web': '1', 'x-cash-ledger-client': 'web' } : {};
  async function request(path, { method = 'GET', token, body, timeout = 18_000 } = {}) {
    if (!cfg.allowed && (token || path === '/v1/auth/login' || (path === '/v1/auth/bootstrap' && method !== 'GET'))) throw new APIError('INSECURE');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    let res;
    try {
      res = await fetcher(cfg.url + path, { method, signal: ctl.signal, redirect: 'error',
        ...(web ? { credentials: 'include' } : {}),
        headers: { accept: 'application/json', ...(token && !web ? { authorization: 'Bearer ' + token } : {}), ...buildHeaders, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (res.url && !res.url.startsWith(cfg.url + '/')) throw new APIError('ADDRESS');
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new APIError(json?.code ?? 'REQUEST_ERROR', res.status);
      if (!json) throw new APIError('REQUEST_ERROR', res.status);
      return json;
    } catch (error) {
      if (error instanceof APIError) throw error;
      throw new APIError(error.name === 'AbortError' ? 'TIMEOUT' : 'OFFLINE');
    } finally { clearTimeout(timer); }
  }
  return { request,
    login: (username, password) => request('/v1/auth/login', { method: 'POST', body: { username, password } }),
    // First run: an empty server has no owner, so the app creates one instead of signing in.
    bootstrapStatus: () => request('/v1/auth/bootstrap'),
    firstOwner: body => request('/v1/auth/bootstrap', { method: 'POST', body }),
    users: token => request('/v1/admin/users',{token}),
    createUser: (token, body) => request('/v1/admin/users',{token,body,method:'POST'}),
    resetUser: (token, id, password) => request('/v1/admin/users/'+encodeURIComponent(id)+'/password',{token,body:{password},method:'PUT'}),
    deactivateUser: (token, id) => request('/v1/admin/users/'+encodeURIComponent(id)+'/deactivate',{token,method:'POST'}),
    reactivateUser: (token, id) => request('/v1/admin/users/'+encodeURIComponent(id)+'/reactivate',{token,method:'POST'}),
    // The role of an account that already exists, changed in place rather than by making a new one.
    changeUserRole: (token, id, role) => request('/v1/admin/users/'+encodeURIComponent(id)+'/role',{token,body:{role},method:'PATCH'}),
    deleteUser: (token, id) => request('/v1/admin/users/'+encodeURIComponent(id),{token,method:'DELETE'}),
    session: token => request('/v1/auth/session', { token }),
    logout: token => request('/v1/auth/logout', { method: 'POST', token }),
    accounts: token => request('/v1/accounts', { token }),
    transactions: (token, includeVoided) => request('/v1/transactions' + (includeVoided ? '?include_voided=1' : ''), { token }),
    // What other people recorded, told to the owner: the list, and opening it.
    notifications: token => request('/v1/notifications', { token }),
    readNotifications: (token, ids) => request('/v1/notifications/read', { method: 'POST', token, body: { ids } }),
    add: (token, body) => request('/v1/transactions', { method: 'POST', token, body, timeout: 75_000 }),
    opening: (token, account, cents) => request('/v1/accounts/opening-balance', { method: 'PUT', token, body: { account, amount: cents / 100 } }),
    // Reconciling an account to the balance the person can see: the server works out the gap and
    // records it as one ordinary entry, so it shows up in the statement like everything else.
    reconcile: (token, account, body) => request('/v1/accounts/' + encodeURIComponent(account) + '/reconcile', { method: 'POST', token, body }),
    void: (token, id) => request('/v1/transactions/' + encodeURIComponent(id) + '/void', { method: 'POST', token }),
    // What the owner changes from Settings. A real delete is separate from a void on purpose.
    remove: (token, id) => request('/v1/transactions/' + encodeURIComponent(id), { method: 'DELETE', token }),
    // A recorded entry stays editable, and its document can arrive afterwards.
    edit: (token, id, body) => request('/v1/transactions/' + encodeURIComponent(id), { method: 'PATCH', token, body }),
    addReceipt: (token, id, images) => request('/v1/transactions/' + encodeURIComponent(id) + '/receipts', { method: 'POST', token, body: { images }, timeout: 75_000 }),
    removeReceipt: (token, id, position) => request('/v1/transactions/' + encodeURIComponent(id) + '/receipts/' + position, { method: 'DELETE', token }),
    addAccount: (token, body) => request('/v1/accounts', { method: 'POST', token, body }),
    removeAccount: (token, name) => request('/v1/accounts/' + encodeURIComponent(name), { method: 'DELETE', token }),
    addCategory: (token, kind, name) => request('/v1/categories', { method: 'POST', token, body: { kind, name } }),
    removeCategory: (token, kind, name) => request('/v1/categories/' + kind + '/' + encodeURIComponent(name), { method: 'DELETE', token }),
    // Recurring rules: read by anyone signed in, written by the owner.
    rules: token => request('/v1/recurring', { token }),
    addRule: (token, body) => request('/v1/recurring', { method: 'POST', token, body }),
    setRule: (token, id, active) => request('/v1/recurring/' + encodeURIComponent(id), { method: 'PATCH', token, body: { active } }),
    removeRule: (token, id) => request('/v1/recurring/' + encodeURIComponent(id), { method: 'DELETE', token }),
    receiptURL: (id, ix) => cfg.url + '/v1/transactions/' + encodeURIComponent(id) + '/receipts/' + ix,
    // A PDF document on an entry: attached or replaced, read as pages, taken off again.
    attachDocument: (token, id, body) => request('/v1/transactions/' + encodeURIComponent(id) + '/document', { method: 'PUT', token, body, timeout: 90_000 }),
    removeDocument: (token, id) => request('/v1/transactions/' + encodeURIComponent(id) + '/document', { method: 'DELETE', token }),
    documentURL: id => cfg.url + '/v1/transactions/' + encodeURIComponent(id) + '/document',
    documentPageURL: (id, page) => cfg.url + '/v1/transactions/' + encodeURIComponent(id) + '/document/pages/' + page,
  };
}

export function latin(s) {
  return s.replace(/[٠-٩۰-۹]/g, c => String('٠١٢٣٤٥٦٧٨٩'.includes(c) ? c.charCodeAt(0) - 0x660 : c.charCodeAt(0) - 0x6f0));
}
export function parseCents(value) {
  const s = latin(String(value)).trim().replaceAll('٫', '.').replace(/[٬,]/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return null;
  const [units, fraction = ''] = s.split('.');
  const n = Number(units) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(n) && n <= MAX_CENTS ? n : null;
}
export function cairoDate(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(now);
  const get = t => p.find(x => x.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function newest(rows) {
  return rows.slice().reverse().sort((a,b) => b.date.localeCompare(a.date) || b.timestamp.localeCompare(a.timestamp));
}
const STRING_KEYS = new Set(Object.keys(STRINGS));

// The name a reconciled gap carries on the server. The entry is an ordinary one; only its label is
// the server's, so each language can read that label in its own words.
export const RECONCILE_LABEL = 'فرق تسوية';
export const sourceLabel = (source, t) => (source === RECONCILE_LABEL && t ? t('reconcile.entryName') : source);

export const errorKey = code => (code && STRING_KEYS.has('err.' + code) ? 'err.' + code : 'err.UNKNOWN');
export const errorText = (error, t) => (t ? t(errorKey(error?.code)) : (error?.code || 'REQUEST_ERROR'));
