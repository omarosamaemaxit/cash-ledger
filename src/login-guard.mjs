import { createHmac, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { ApiError } from './state.mjs';

const WINDOW = 900_000;
const PER_CLIENT = 10;
const LIMIT = 4096;

function normalize(raw) {
  if (typeof raw !== 'string') return '';
  const space = raw.trim().toLowerCase();
  const mapped = space.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  const ip = mapped || space;
  return isIP(ip) ? ip : '';
}
function bucket(ip) {
  if (isIP(ip) !== 6 || ip.includes('.')) return ip;
  const [before, after] = ip.split('::');
  const left = before ? before.split(':') : [], right = after ? after.split(':') : [];
  const groups = after === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  return groups.slice(0,4).map(h => parseInt(h,16).toString(16)).join(':') + '::/64';
}
export function trustedPeers(raw = '') {
  if (!raw.trim()) return new Set();
  const ips = raw.split(',').map(normalize);
  if (ips.some(ip => !ip)) throw Error('Set TRUSTED_PROXY_IPS to exact IP addresses, not hostnames, ranges or wildcards');
  return new Set(ips);
}
export const peerAddress = req => normalize(req.socket.remoteAddress);
export function clientSource(req, proxies) {
  const peer = normalize(req.socket.remoteAddress);
  // Trust exactly one proxy-written header, only from a specifically configured peer.
  if (peer && proxies.has(peer)) {
    const real = normalize(req.headers['x-real-ip']);
    if (real) return bucket(real);
  }
  return bucket(peer) || 'unknown';
}

export class LoginGuard {
  constructor({ logger, proxies = new Set(), clock = Date.now }) {
    this.logger = logger; this.proxies = proxies; this.clock = clock;
    this.sources = new Map(); this.logKey = randomBytes(32); this.logWindow = { at: null, count: 0 };
  }
  before(req) {
    let source = clientSource(req,this.proxies);
    const now = this.clock();
    if (this.sources.size >= LIMIT && !this.sources.has(source)) {
      for (const [key, value] of this.sources) if (value.until <= now) this.sources.delete(key);
      if (this.sources.size >= LIMIT) source = 'overflow';
    }
    let current = this.sources.get(source);
    if (!current || current.until <= now) { current = { until: now + WINDOW, tries: 0 }; this.sources.set(source,current); }
    if (current.tries >= PER_CLIENT) {
      const e = new ApiError(429, 'RATE_LIMITED'); e.retryAfter = Math.ceil((current.until-now)/1000);
      this.failure(source,e,now); throw e;
    }
    current.tries++;
    return source;
  }
  failure(source, error, now = this.clock()) {
    const at = Math.floor(now / 60_000);
    if (this.logWindow.at !== at) this.logWindow = { at, count: 0 };
    if (this.logWindow.count++ >= 30) return;
    const sourceTag = createHmac('sha256',this.logKey).update(source).digest('hex').slice(0,12);
    this.logger.warn?.(JSON.stringify({ event:'login_rejected', reason:error.code || 'INTERNAL_ERROR', sourceTag }));
  }
}
