import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

// The web build of the same app, served by the same server as the API so the browser works
// against one origin: no CORS, no second address to type, and the session cookie belongs to the
// host the ledger already lives on.
//
// Both files are read once, at startup. The bundle cannot change while the process runs, and a
// request path is only ever compared against the two names below, never joined onto a directory.
export function loadWebApp(dir) {
  if (!dir) return null;
  const read = name => { try { return readFileSync(join(dir, name)); } catch { return null; } };
  const index = read('index.html'), bundle = read('bundle.js');
  if (!index || !bundle) return null;
  const tag = buf => '"' + createHash('sha256').update(buf).digest('hex').slice(0, 32) + '"';
  return { index, bundle, indexTag: tag(index), bundleTag: tag(bundle) };
}

// The page draws the app with its own code and styles, and talks to nothing but this origin.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// Everything the browser needs to draw the app, and nothing else. The app keeps its screens in
// its own state rather than in URLs, so any path under /app opens the app instead of a 404.
export function serveWebApp(app, req, res, path) {
  if (!app) return false;
  const method = req.method;
  if (method !== 'GET' && method !== 'HEAD') return false;
  let file = null;
  if (path === '/app' || path === '/app/' || path === '/app/index.html') file = 'index';
  else if (path === '/app/bundle.js') file = 'bundle';
  else if (path.startsWith('/app/')) file = 'index';
  else return false;
  const body = app[file], tag = file === 'index' ? app.indexTag : app.bundleTag;
  const headers = {
    'content-type': file === 'index' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8',
    'content-security-policy': CSP,
    // The bundle's name carries no version, so a browser has to ask before reusing a copy: an
    // upgrade reaches a page that was left open instead of serving yesterday's code.
    'cache-control': 'no-cache',
    etag: tag,
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    // The ledger is nobody's search result.
    'x-robots-tag': 'noindex, nofollow',
  };
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, headers); return res.end(); }
  res.writeHead(200, { ...headers, 'content-length': body.length });
  res.end(method === 'HEAD' ? undefined : body);
  return true;
}
