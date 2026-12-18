import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect,migrate } from '../db.mjs';
import { PgLedger } from '../ledger.mjs';
import { DiskReceipts } from '../../src/state.mjs';
import { httpServer } from '../../src/http.mjs';

if(process.env.LEDGER_V2_TEST_DB!=='yes')throw Error('Set LEDGER_V2_TEST_DB=yes only for a dedicated empty Postgres database.');
let pool,store,ledger,folder,omar,other;
const FIXTURE_PIN='86420975', PEPPER='a'.repeat(64), CLOCK=Date.parse('2026-12-17T23:30:02.123Z');
const jpeg=Buffer.from([255,216,255,224,1,2,255,217]);
const image=jpeg.toString('base64');
const cash='الخزنة', source='تحويل';
const payload=extra=>({id:randomUUID(),cents:25,date:'2026-12-18',kind:'in',account:cash,source,note:'',images:[],...extra});
before(async()=>{
  pool=connect();
  assert.equal((await pool.query("SELECT to_regnamespace('ledger') IS NULL AS fresh")).rows[0].fresh,true,'Use a new test database');
  await migrate(pool);await migrate(pool);
  folder=await mkdtemp(join(tmpdir(),'cash-ledger-v2-test-'));store=new DiskReceipts(folder);await store.init();
  ledger=new PgLedger({pool,receipts:store,pepper:PEPPER,clock:()=>CLOCK});
});
after(async()=>{if(pool)await pool.end();if(folder)await rm(folder,{recursive:true,force:true});});

test('migrations seed four blank accounts, three inactive-PIN users and no transactions or receipts',async()=>{
  assert.equal((await pool.query('SELECT count(*) FROM schema_migrations')).rows[0].count,'2');
  assert.equal((await pool.query('SELECT count(*) FROM accounts WHERE opening_cents IS NULL')).rows[0].count,'4');
  assert.equal((await pool.query('SELECT count(*) FROM users WHERE pin_hash IS NULL')).rows[0].count,'3');
  assert.equal((await pool.query('SELECT count(*) FROM transactions')).rows[0].count,'0');
  assert.deepEqual((await ledger.options()).map(o=>Object.keys(o)),[['id','name'],['id','name'],['id','name']]);
});

test('fresh one-time PIN enrollment, expiry/replacement, and no enrolled PIN overwrite',async()=>{
  await assert.rejects(ledger.login('omar',FIXTURE_PIN),{code:'INVALID_LOGIN'});
  const old=await ledger.issue('omar');const current=await ledger.issue('omar');
  await assert.rejects(ledger.activate('omar',old.code,FIXTURE_PIN),{code:'INVALID_ENROLLMENT'});
  await assert.rejects(ledger.activate('omar',current.code,'12345678'),{code:'PIN_POLICY'});
  const act=await ledger.activate('omar',current.code,FIXTURE_PIN);assert.equal(act.role,'owner');
  await assert.rejects(ledger.activate('omar',current.code,FIXTURE_PIN),{code:'INVALID_ENROLLMENT'});
  await assert.rejects(ledger.issue('omar'),{code:'ALREADY_ENROLLED'});
  const login=await ledger.login('omar',FIXTURE_PIN);omar=login.token;assert.notEqual(act.token,omar);
  await assert.rejects(ledger.session(act.token),{code:'AUTH_REQUIRED'});
  const one=await ledger.issue('ahmed');other=(await ledger.activate('ahmed',one.code,FIXTURE_PIN)).token;
  const exp=await ledger.issue('member3');
  await assert.rejects(new PgLedger({pool,receipts:store,pepper:PEPPER,clock:()=>CLOCK+30*60_000}).activate('member3',exp.code,FIXTURE_PIN),{code:'INVALID_ENROLLMENT'});
  assert.equal((await pool.query('SELECT pin_hash=$1 AS raw FROM users WHERE id=$2',[FIXTURE_PIN,'omar'])).rows[0].raw,false);
});

test('failed login counters commit, API session still succeeds and expiry is enforced',async()=>{
  for(let i=0;i<6;i++) await assert.rejects(ledger.login('no-such',FIXTURE_PIN),{code:'INVALID_LOGIN'});
  await assert.rejects(ledger.login('still-wrong',FIXTURE_PIN),{code:'RATE_LIMITED',retryAfter:900});
  assert.equal((await pool.query("SELECT attempts FROM login_counters WHERE bucket='user:unknown'")).rows[0].attempts,6);
  assert.equal((await ledger.session(omar)).name,'عمر');
  const expired=new PgLedger({pool,receipts:store,pepper:PEPPER,clock:()=>CLOCK+28_800_000});
  await assert.rejects(expired.session(omar),{code:'AUTH_REQUIRED'});
});

test('serial write, atomic duplicate, never-reuse audit IDs, void and integer balance',async()=>{
  const x=payload();
  assert.equal((await ledger.accounts(omar)).total,null);
  await ledger.setOpening(omar,{account:cash,amount:'1,000.02'});
  const results=await Promise.all([ledger.add(omar,x),ledger.add(omar,x),ledger.add(omar,x)]);
  assert.equal(results.filter(r=>r.duplicate).length,2);
  await assert.rejects(ledger.add(other,x),{code:'ID_IN_USE'});
  assert.equal((await ledger.accounts(omar)).accounts[0].balance,100027);
  assert.equal((await ledger.transactions(omar)).rows[0].timestamp,new Date(CLOCK).toISOString());
  await ledger.void(other,x.id);
  const audited=(await pool.query('SELECT voided_by,voided_user_id FROM transactions WHERE id=$1',[x.id])).rows[0];
  assert.equal(audited.voided_user_id,'ahmed');assert.equal(audited.voided_by,'أحمد');
  assert.deepEqual(await ledger.add(omar,x),{ok:true,duplicate:true});
  assert.deepEqual((await ledger.transactions(omar)).rows,[]);
  assert.equal((await ledger.accounts(omar)).accounts[0].balance,100002);
});

test('receipt stored under an authenticated transaction with integrity metadata and retained after void',async()=>{
  const x=payload({kind:'out',note:'Test receipt',images:[image]});
  await ledger.add(omar,x);
  const info=(await pool.query('SELECT storage_id,byte_size,sha256 FROM receipts WHERE transaction_id=$1',[x.id])).rows[0];
  assert.equal(info.byte_size,jpeg.length);assert.match(info.sha256,/^[a-f0-9]{64}$/);
  await assert.rejects(ledger.receipt(null,x.id,0),{code:'AUTH_REQUIRED'});
  assert.deepEqual(await ledger.receipt(omar,x.id,0),jpeg);
  await ledger.void(omar,x.id);
  await assert.rejects(ledger.receipt(omar,x.id,0),{code:'NOT_FOUND'});
  assert.deepEqual(await store.read(info.storage_id),jpeg);
});

test('HTTP /readyz, options, login/session, accounts, writes gate and logout work against Postgres',async t=>{
  const service=httpServer(new PgLedger({pool,receipts:store,pepper:PEPPER,writes:false,clock:()=>CLOCK}),{warn:()=>{},error:()=>{}});
  const ready=once(service,'listening');service.listen(0,'127.0.0.1');await ready;
  t.after(()=>new Promise(r=>service.close(r)));
  const base='http://127.0.0.1:'+service.address().port;
  const get=(path,token)=>fetch(base+path,{headers:token?{authorization:'Bearer '+token}:{}});
  const post=(path,body,token)=>fetch(base+path,{method:'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json'},body:JSON.stringify(body)});
  assert.deepEqual(await (await get('/readyz')).json(),{ok:true,store:'postgres'});
  assert.equal((await (await get('/v1/auth/options')).json()).activation,true);
  assert.equal((await get('/v1/accounts')).status,401);
  const r=await post('/v1/auth/login',{account:'omar',pin:FIXTURE_PIN});assert.equal(r.status,200);
  const {token}=await r.json();
  assert.equal((await get('/v1/auth/session',token)).status,200);
  assert.equal((await (await get('/v1/accounts',token)).json()).accounts.length,4);
  const blocked=await post('/v1/transactions',payload(),token);
  assert.equal(blocked.status,503);assert.equal((await blocked.json()).code,'WRITES_DISABLED');
  await post('/v1/auth/logout',{},token);assert.equal((await get('/v1/auth/session',token)).status,401);
});
