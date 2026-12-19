import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import pg from 'pg';

export function connect(options) {
  const pool = new pg.Pool({
    options:'-c search_path=ledger,pg_catalog', max:8, idleTimeoutMillis:15_000,
    statement_timeout:30_000, connectionTimeoutMillis:8_000, ...options,
  });
  // pg discards the failed idle connection. Keep readiness able to detect and recover from a DB restart.
  pool.on('error', error => console.error(JSON.stringify({ event:'postgres_idle_error', code:error.code || 'DISCONNECTED' })));
  return pool;
}
export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export async function tx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch(e) { await client.query('ROLLBACK').catch(()=>{}); throw e; }
  finally { client.release(); }
}
// Two migrations that shipped in earlier releases carried the first deployment's own rows and one
// of its usernames. Those files are now empty so a fresh install starts with nothing at all.
// A database that already applied the old file keeps every row it has: only the digest recorded
// for it is brought up to date, so an existing server still starts on this release.
export const SUPERSEDED = {
  '002_fresh_defaults.sql': ['543b42aca0ba2ec83a81b783a4a91588f5ecdbe4e5cb2db617262bb63d11071e'],
  '004_roles.sql': ['53cae0f6fb46f9b8173efbc96f9bf0f4034fb4969dc037b2600746b46dd7a1c6'],
};
export async function migrate(pool) {
  const folder = new URL('./migrations/', import.meta.url);
  const files = (await readdir(folder)).filter(s=>/^\d+_[a-z_]+\.sql$/.test(s)).sort();
  await tx(pool, async client=>{
    await client.query('SELECT pg_advisory_xact_lock(72821466,1)');
    await client.query('CREATE SCHEMA IF NOT EXISTS ledger');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Map((await client.query('SELECT name, sha256 FROM schema_migrations')).rows.map(r=>[r.name,r.sha256]));
    if ([...done.keys()].some(name=>!files.includes(name))) throw Error('Database is newer than this app');
    for (const name of files) {
      const sql = await readFile(new URL(name,folder),'utf8'), sha = digest(sql);
      if (done.get(name) === sha) continue;
      if (done.has(name)) {
        if (!SUPERSEDED[name]?.includes(done.get(name))) throw Error(`Applied migration ${name} has changed`);
        await client.query('UPDATE schema_migrations SET sha256=$1 WHERE name=$2',[sha,name]);
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)',[name,sha]);
    }
  });
}
export const writeLock = db => db.query('SELECT pg_advisory_xact_lock(72821466,2)');
export const authLock = db => db.query('SELECT pg_advisory_xact_lock(72821466,3)');
export function safeInteger(s) {
  const n = Number(s);
  if (!Number.isSafeInteger(n)) throw Error('Ledger value exceeds safe integer range');
  return n;
}
export async function accountRows(db) {
  // entries counts every row on the account, voided ones included: that is exactly what a real
  // delete of the account would remove, and the confirmation states it before it happens.
  const result = await db.query(`SELECT a.name,a.opening_cents,
    CASE WHEN a.opening_cents IS NULL THEN NULL ELSE a.opening_cents+COALESCE(net.change,0) END AS balance,
    (SELECT count(*) FROM transactions t WHERE t.account_id=a.id)::int AS entries
    FROM accounts a LEFT JOIN (
      SELECT account_id,sum(CASE WHEN kind='in' THEN amount_cents ELSE -amount_cents END) AS change
      FROM transactions WHERE voided_at IS NULL GROUP BY account_id
    ) net ON net.account_id=a.id ORDER BY a.display_order`);
  return result.rows.map(({name,opening_cents,balance,entries})=>({name,opening:opening_cents===null?null:safeInteger(opening_cents),balance:balance===null?null:safeInteger(balance),entries}));
}
// The total is only a number when every account on the ledger has an opening balance.
export const totalOf = accounts => accounts.length>0 && accounts.every(a=>a.balance!==null) ? safeInteger(accounts.reduce((n,a)=>n+BigInt(a.balance),0n)) : null;
