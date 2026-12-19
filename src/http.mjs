import { createServer } from 'node:http';
import { createServer as createTLS } from 'node:https';
import { ApiError } from './state.mjs';
import { LoginGuard } from './login-guard.mjs';
import { privacyHtml } from './privacy.mjs';

const MEG = 1024 * 1024;
function send(res, status, data) {
  if (res.destroyed) return;
  const text = JSON.stringify(data);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}
// Static policy page: no JSON envelope, no store, no tracking. Cached briefly and locked down by CSP.
function sendHTML(res, html, head) {
  if (res.destroyed) return;
  const body = Buffer.from(html, 'utf8');
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'public, max-age=600',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'referrer-policy': 'no-referrer',
  });
  res.end(head ? undefined : body);
}
function bearer(req) { return /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1]; }
// Names in the path are percent-encoded by the app, and accounts are named in Arabic.
const decode = value => { try { return decodeURIComponent(value); } catch { return value; } };
async function readJSON(req, max) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new ApiError(415, 'JSON_REQUIRED');
  if (+(req.headers['content-length'] ?? 0) > max) throw new ApiError(413, 'BODY_TOO_LARGE');
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > max) { chunks.length = 0; throw new ApiError(413, 'BODY_TOO_LARGE'); }
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
    return data;
  } catch { throw new ApiError(400, 'INVALID_JSON'); }
}

export function httpServer(ledger, log = console, tls, demoOrigin, proxies) {
  const loginGuard = new LoginGuard({ logger: log, proxies });
  // The policy page is built once per server from PRIVACY_CONTACT, which each host sets itself.
  const privacyPage = privacyHtml(process.env.PRIVACY_CONTACT);
  let uploads = 0;
  return (tls ? createTLS : createServer)({ ...tls, requestTimeout: 45_000, headersTimeout: 10_000, connectionsCheckingInterval: 1000 }, async (req, res) => {
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    if (demoOrigin && req.headers.origin === demoOrigin) {
      res.setHeader('access-control-allow-origin', demoOrigin);
      res.setHeader('access-control-allow-headers', 'authorization, content-type');
      res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    }
    const path = req.url?.split('?')[0];
    const method = req.method, token = bearer(req);
    try {
      if ((method === 'GET' || method === 'HEAD') && (path === '/privacy' || path === '/privacy/')) return sendHTML(res, privacyPage, method === 'HEAD');
      if (method === 'GET' && path === '/healthz') return send(res, 200, { ok: true });
      if (method === 'GET' && path === '/readyz' && ledger.ready) {
        try { await ledger.ready(); } catch { throw new ApiError(503, 'NOT_READY'); }
        return send(res, 200, { ok: true, store: 'postgres' });
      }
      // First run on an empty server: whether it still needs an owner, and creating that owner.
      if (method === 'GET' && path === '/v1/auth/bootstrap') return send(res, 200, await ledger.bootstrapStatus());
      if (method === 'POST' && path === '/v1/auth/bootstrap') {
        const source = loginGuard.before(req);
        try {
          const { username, name, password } = await readJSON(req, 4096);
          return send(res, 201, await ledger.firstOwner({ username, name, password }));
        } catch (e) { loginGuard.failure(source, e); throw e; }
      }
      if (method === 'POST' && path === '/v1/auth/login') {
        const source = loginGuard.before(req);
        try {
          const { username, password } = await readJSON(req, 4096);
          return send(res, 200, await ledger.login(username, password));
        } catch (e) { loginGuard.failure(source, e); throw e; }
      }
      if (method === 'GET' && path === '/v1/admin/users') return send(res, 200, await ledger.users(token));
      if (method === 'POST' && path === '/v1/admin/users') {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        return send(res, 201, await ledger.createUser(token, await readJSON(req, 4096)));
      }
      const management = /^\/v1\/admin\/users\/([^/]+)\/(deactivate|reactivate|password)$/.exec(path ?? '');
      if (management && management[2] === 'deactivate' && method === 'POST') return send(res, 200, await ledger.deactivateUser(token, management[1]));
      if (management && management[2] === 'reactivate' && method === 'POST') return send(res, 200, await ledger.reactivateUser(token, management[1]));
      if (management && management[2] === 'password' && method === 'PUT') {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        return send(res, 200, await ledger.resetUser(token, management[1], await readJSON(req, 4096)));
      }
      const removal = /^\/v1\/admin\/users\/([^/]+)$/.exec(path ?? '');
      if (removal && method === 'DELETE') return send(res, 200, await ledger.deleteUser(token, removal[1]));
      if (method === 'GET' && path === '/v1/auth/session') return send(res, 200, { ok: true, ...await ledger.session(token) });
      if (method === 'POST' && path === '/v1/auth/logout') return send(res, 200, await ledger.logout(token));
      if (method === 'GET' && path === '/v1/accounts') return send(res, 200, await ledger.accounts(token));
      if (method === 'POST' && path === '/v1/accounts') {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        return send(res, 201, await ledger.createAccount(token, await readJSON(req, 4096)));
      }
      const accountRoute = /^\/v1\/accounts\/([^/]+)$/.exec(path ?? '');
      if (method === 'DELETE' && accountRoute) return send(res, 200, await ledger.deleteAccount(token, decode(accountRoute[1])));
      if (method === 'POST' && path === '/v1/categories') {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        return send(res, 201, await ledger.createCategory(token, await readJSON(req, 4096)));
      }
      const categoryRoute = /^\/v1\/categories\/(in|out)\/([^/]+)$/.exec(path ?? '');
      if (method === 'DELETE' && categoryRoute) return send(res, 200, await ledger.deleteCategory(token, categoryRoute[1], decode(categoryRoute[2])));
      if (method === 'GET' && path === '/v1/transactions') return send(res, 200, await ledger.transactions(token,{includeVoided:new URLSearchParams(req.url?.split('?')[1]??'').get('include_voided')==='1'}));
      // Recurring rules: read for anyone signed in, changed by the owner only.
      if (method === 'GET' && path === '/v1/recurring') return send(res, 200, await ledger.rules(token));
      if (method === 'POST' && path === '/v1/recurring') {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        return send(res, 201, await ledger.addRule(token, await readJSON(req, 8192)));
      }
      const ruleRoute = /^\/v1\/recurring\/([^/]+)$/.exec(path ?? '');
      if (ruleRoute && method === 'PATCH') {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        return send(res, 200, await ledger.setRule(token, ruleRoute[1], await readJSON(req, 4096)));
      }
      if (ruleRoute && method === 'DELETE') return send(res, 200, await ledger.deleteRule(token, ruleRoute[1]));
      if (method === 'PUT' && path === '/v1/accounts/opening-balance') {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        return send(res, 200, await ledger.setOpening(token, await readJSON(req, 8192)));
      }
      if (method === 'POST' && path === '/v1/transactions') {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        if (uploads >= 3) throw new ApiError(503, 'BUSY');
        uploads++;
        try {
          await ledger.session(token); // Reject invalid credentials before buffering images; check again under write lock.
          const result = await ledger.add(token, await readJSON(req, 22 * MEG));
          return send(res, result.duplicate ? 200 : 201, result);
        } finally { uploads--; }
      }
      const voidRoute = /^\/v1\/transactions\/([^/]+)\/void$/.exec(path ?? '');
      if (method === 'POST' && voidRoute) return send(res, 200, await ledger.void(token, voidRoute[1]));
      // A document added to an entry after it was recorded. Same buffering limit as a new entry.
      const receiptList = /^\/v1\/transactions\/([^/]+)\/receipts$/.exec(path ?? '');
      if (method === 'POST' && receiptList) {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        if (uploads >= 3) throw new ApiError(503, 'BUSY');
        uploads++;
        try {
          await ledger.session(token);
          return send(res, 201, await ledger.addReceipt(token, receiptList[1], await readJSON(req, 22 * MEG)));
        } finally { uploads--; }
      }
      const entryRoute = /^\/v1\/transactions\/([^/]+)$/.exec(path ?? '');
      // Editing a recorded entry: owner and member, never a viewer.
      if (method === 'PATCH' && entryRoute) {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        return send(res, 200, await ledger.editEntry(token, entryRoute[1], await readJSON(req, 8192)));
      }
      if (method === 'DELETE' && entryRoute) return send(res, 200, await ledger.deleteEntry(token, entryRoute[1]));
      // A PDF document on an entry: attached or replaced, read as pages, and taken off again.
      const pageRoute = /^\/v1\/transactions\/([^/]+)\/document\/pages\/([0-9]{1,3})$/.exec(path ?? '');
      if (method === 'GET' && pageRoute) {
        const bytes = await ledger.documentPage(token, pageRoute[1], +pageRoute[2]);
        res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': bytes.length, 'content-disposition': 'inline; filename="page.jpg"' });
        return res.end(bytes);
      }
      const documentRoute = /^\/v1\/transactions\/([^/]+)\/document$/.exec(path ?? '');
      if (documentRoute && method === 'PUT') {
        if (!token) throw new ApiError(401, 'AUTH_REQUIRED');
        if (uploads >= 3) throw new ApiError(503, 'BUSY');
        uploads++;
        try {
          await ledger.session(token); // Reject invalid credentials before buffering the file.
          return send(res, 201, await ledger.attachDocument(token, documentRoute[1], await readJSON(req, 22 * MEG)));
        } finally { uploads--; }
      }
      if (documentRoute && method === 'GET') {
        const { bytes, name } = await ledger.document(token, documentRoute[1]);
        res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': bytes.length, 'content-disposition': `inline; filename="${String(name).replace(/[^\x20-\x7e]|["\\]/g, '_')}"` });
        return res.end(bytes);
      }
      if (documentRoute && method === 'DELETE') return send(res, 200, await ledger.removeDocument(token, documentRoute[1]));
      const receiptRoute = /^\/v1\/transactions\/([^/]+)\/receipts\/([0-3])$/.exec(path ?? '');
      if (method === 'DELETE' && receiptRoute) return send(res, 200, await ledger.removeReceipt(token, receiptRoute[1], +receiptRoute[2]));
      if (method === 'GET' && receiptRoute) {
        const bytes = await ledger.receipt(token, receiptRoute[1], +receiptRoute[2]);
        res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': bytes.length, 'content-disposition': 'inline; filename="receipt.jpg"' });
        return res.end(bytes);
      }
      throw new ApiError(404, 'NOT_FOUND');
    } catch (e) {
      const status = e instanceof ApiError ? e.status : e?.code === '57014' || e?.code === '55P03' ? 503 : 500;
      if (status === 429) res.setHeader('retry-after', e.retryAfter ?? 900);
      if (!req.complete || !req.readableEnded) { res.setHeader('connection', 'close'); res.shouldKeepAlive = false; }
      if (status >= 500 && status !== 503) {
        log.error(JSON.stringify({ error: e instanceof ApiError ? e.code : 'INTERNAL_ERROR', operation: e.operation, upstreamStatus: e.upstreamStatus }));
      }
      return send(res, status, { ok: false, code: e instanceof ApiError ? e.code : status===503 ? 'BUSY' : 'INTERNAL_ERROR' });
    }
  });
}
