import { randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export class ApiError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

export class Mutex {
  #busy = false;
  #queue = [];
  async run(ms, fn) {
    if (this.#busy) await new Promise((resolve, reject) => {
      if (this.#queue.length >= 32) return reject(new ApiError(503, 'BUSY'));
      const entry = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(() => {
        this.#queue = this.#queue.filter(item => item !== entry);
        reject(new ApiError(503, 'BUSY'));
      }, ms);
      this.#queue.push(entry);
    });
    this.#busy = true;
    try { return await fn(); }
    finally {
      const next = this.#queue.shift();
      if (next) next(); else this.#busy = false;
    }
  }
}

async function atomicWrite(path, bytes) {
  const tmp = path + '.' + randomBytes(10).toString('hex') + '.tmp';
  try {
    const file = await open(tmp, 'wx', 0o600);
    try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
    await rename(tmp, path);
    const dir = await open(dirname(path), 'r');
    try { await dir.sync(); } finally { await dir.close(); }
  } finally { await unlink(tmp).catch(() => {}); }
}

export const emptyState = () => ({ sessions: {}, counters: {}, mutationPending: false });

export class MemoryState {
  constructor() { this.data = emptyState(); }
  async read() { return structuredClone(this.data); }
  async write(data) { this.data = structuredClone(data); }
}

export class DiskState {
  constructor(dir) { this.dir = dir; this.path = join(dir, 'state.json'); }
  async init() { await mkdir(this.dir, { recursive: true, mode: 0o700 }); await this.read(); }
  async read() {
    try {
      const data = JSON.parse(await readFile(this.path, 'utf8'));
      if (!data.sessions || !data.counters || typeof data.mutationPending !== 'boolean') throw Error('Invalid state file');
      return data;
    } catch (e) { if (e.code === 'ENOENT') return emptyState(); throw e; }
  }
  async write(data) { await atomicWrite(this.path, JSON.stringify(data)); }
}

export class DiskReceipts {
  constructor(dir) { this.dir = join(dir, 'receipts'); }
  async init() { await mkdir(this.dir, { recursive: true, mode: 0o700 }); }
  // Photos keep the .jpg they have always had. A document's original arrives as .pdf beside the
  // pages rendered from it, so nothing already stored has to be renamed.
  #file(id, ext = 'jpg') {
    if (!/^[a-f0-9]{48}$/.test(id)) throw new ApiError(404, 'NOT_FOUND');
    if (!/^[a-z0-9]{1,8}$/.test(ext)) throw new ApiError(404, 'NOT_FOUND');
    return join(this.dir, id + '.' + ext);
  }
  async put(bytes, ext = 'jpg') {
    const id = randomBytes(24).toString('hex');
    await atomicWrite(this.#file(id, ext), bytes);
    return id;
  }
  async read(id, ext = 'jpg', max = 4_194_304) {
    let f;
    try {
      f = await open(this.#file(id, ext), 'r');
      const stat = await f.stat();
      if (!stat.isFile() || stat.size > max) throw new ApiError(404, 'NOT_FOUND');
      return await f.readFile();
    } catch (e) {
      if (e.code === 'ENOENT') throw new ApiError(404, 'NOT_FOUND');
      throw e;
    } finally { await f?.close(); }
  }
  async remove(id, ext = 'jpg') { await unlink(this.#file(id, ext)); }
}
