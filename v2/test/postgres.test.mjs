import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect,migrate,digest,tx } from '../db.mjs';
import { PgLedger } from '../ledger.mjs';
import { DiskReceipts } from '../../src/state.mjs';
import { httpServer } from '../../src/http.mjs';
import { trustedPeers } from '../../src/login-guard.mjs';
import { allowedPassword } from '../password.mjs';

if(process.env.LEDGER_V2_TEST_DB!=='yes')throw Error('Set LEDGER_V2_TEST_DB=yes only for a dedicated empty Postgres database.');
let pool,store,ledger,folder,ownerToken,memberToken,member,owner;
const FIRST='Fixture cactus lantern boat', SECOND='Another fixture cherry bouquet', RESET='Different fixture maple meadow', WRONG='Incorrect fixture gravel list';
const CLOCK=Date.parse('2026-12-17T23:30:02.123Z');
const jpeg=Buffer.from([255,216,255,224,1,2,255,217]);
const cash='الخزنة', source='تحويل', auditId='a'.repeat(32);
const payload=extra=>({id:randomUUID(),cents:25,date:'2026-12-18',kind:'in',account:cash,source,note:'',images:[],...extra});

before(async()=>{
  pool=connect();
  assert.equal((await pool.query("SELECT to_regnamespace('ledger') IS NULL AS fresh")).rows[0].fresh,true,'Use a new test database');
  // Materialize the previously deployed state using the exact old migration digests, then upgrade it in place.
  await tx(pool,async db=>{
    await db.query('CREATE SCHEMA ledger');
    await db.query('CREATE TABLE schema_migrations(name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    for(const name of ['001_ledger.sql','002_fresh_defaults.sql']){
      const sql=await readFile(new URL('../migrations/'+name,import.meta.url),'utf8');
      await db.query(sql);await db.query('INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)',[name,digest(sql)]);
    }
    await db.query("UPDATE users SET pin_hash=$1,pin_salt=$2 WHERE id='omar'",['a'.repeat(64),'b'.repeat(64)]);
    await db.query("INSERT INTO sessions(user_id,token_hash,expires_at) VALUES('omar',$1,$2)",['c'.repeat(64),new Date(CLOCK+60_000)]);
    await db.query("INSERT INTO enrollment(user_id,code_hash,expires_at) VALUES('ahmed',$1,$2)",['d'.repeat(64),new Date(CLOCK+60_000)]);
    await db.query(`INSERT INTO transactions(id,booking_date,kind,amount_cents,account_id,recorded_by,recorded_user_id,recorded_at,voided_by,voided_user_id,voided_at)
      SELECT $1,'2026-12-17','in',25,id,'Old actor','omar',$2,'Old actor','omar',$2 FROM accounts WHERE display_order=1`,[auditId,new Date(CLOCK)]);
  });
  await migrate(pool);await migrate(pool);
  folder=await mkdtemp(join(tmpdir(),'cash-ledger-pass-test-'));store=new DiskReceipts(folder);await store.init();
  ledger=new PgLedger({pool,receipts:store,clock:()=>CLOCK});
});
after(async()=>{if(pool)await pool.end();if(folder)await rm(folder,{recursive:true,force:true});});

test('actual in-place migration retains ledger and actor, destroys old auth material, and is idempotent',async()=>{
  assert.equal((await pool.query('SELECT count(*) FROM schema_migrations')).rows[0].count,'3');
  assert.equal((await pool.query('SELECT count(*) FROM accounts WHERE opening_cents IS NULL')).rows[0].count,'4');
  assert.equal((await pool.query("SELECT count(*) FROM users WHERE active OR username IS NOT NULL")).rows[0].count,'0');
  assert.equal((await pool.query('SELECT recorded_user_id FROM transactions WHERE id=$1',[auditId])).rows[0].recorded_user_id,'omar');
  assert.equal((await pool.query('SELECT count(*) FROM sessions')).rows[0].count,'0');
  assert.equal((await pool.query("SELECT to_regclass('ledger.enrollment') IS NULL AS dropped")).rows[0].dropped,true);
  const cols=(await pool.query("SELECT column_name FROM information_schema.columns WHERE table_schema='ledger' AND table_name='users'")).rows.map(r=>r.column_name);
  assert.ok(!cols.includes('pin_hash')&&!cols.includes('pin_salt'));
});

test('strong passphrases, fresh console bootstrap guard, scrypt storage, case-insensitive sign-in',async()=>{
  assert.equal(allowedPassword('password12345','omar'),false);
  assert.equal(allowedPassword('123456789012','omar'),false);
  assert.equal(allowedPassword('omar1995','omar'),true);
  assert.equal(allowedPassword('omar199','omar'),false);
  assert.equal(allowedPassword('1234567','omar'),false);
  assert.equal(allowedPassword('omar1995omar1995','omar'),true);
  assert.equal(allowedPassword(FIRST,'omar'),true);
  owner=await ledger.bootstrap({username:'Omar',name:'عمر',password:FIRST});assert.equal(owner.username,'omar');assert.equal(owner.role,'owner');
  await assert.rejects(ledger.bootstrap({username:'different',name:'Other',password:FIRST}),{code:'OWNER_ALREADY_EXISTS'});
  const stored=(await pool.query('SELECT password_hash FROM users WHERE id=$1',[owner.id])).rows[0].password_hash;
  assert.match(stored,/^scrypt-v1\$[0-9a-f]{64}\$[0-9a-f]{64}$/);assert.ok(!stored.includes(FIRST));
  const first=await ledger.login('OMAR',FIRST), second=await ledger.login(' oMaR ',FIRST);
  ownerToken=second.token;
  await assert.rejects(ledger.session(first.token),{code:'AUTH_REQUIRED'});
  assert.equal((await ledger.session(ownerToken)).username,'omar');
});

test('owner can create; case-insensitive duplicates and all member account-management actions fail',async()=>{
  await assert.rejects(ledger.createUser(ownerToken,{username:'bad@user',name:'Wrong',password:SECOND}),{code:'INVALID_USER'});
  member=(await ledger.createUser(ownerToken,{username:'Ahmed',name:'أحمد',password:SECOND})).user;
  memberToken=(await ledger.login('ahmed',SECOND)).token;
  await assert.rejects(ledger.createUser(ownerToken,{username:'AHMED',name:'Duplicate',password:SECOND}),{code:'USERNAME_IN_USE'});
  const visible=await ledger.users(ownerToken);assert.deepEqual(visible.users.map(u=>u.username),['omar','ahmed']);
  assert.ok(visible.users.every(u=>Object.keys(u).sort().join(',')==='active,id,name,role,username'));
  await assert.rejects(ledger.users(memberToken),{code:'OWNER_REQUIRED'});
  await assert.rejects(ledger.createUser(memberToken,{username:'other',name:'No',password:SECOND}),{code:'OWNER_REQUIRED'});
  await assert.rejects(ledger.resetUser(memberToken,owner.id,{password:RESET}),{code:'OWNER_REQUIRED'});
  await assert.rejects(ledger.deactivateUser(memberToken,owner.id),{code:'OWNER_REQUIRED'});
  await assert.rejects(ledger.deactivateUser(ownerToken,owner.id),{code:'CANNOT_MANAGE_SELF'});
});

test('wrong passwords commit five failed attempts; lockout, reset, deactivation and audit',async()=>{
  for(let i=0;i<5;i++)await assert.rejects(ledger.login(i%2?'AHMED':'ahmed',WRONG),{code:'INVALID_LOGIN'});
  await assert.rejects(ledger.login('ahmed',SECOND),{code:'RATE_LIMITED',retryAfter:900});
  await ledger.resetUser(ownerToken,member.id,{password:RESET});
  await assert.rejects(ledger.session(memberToken),{code:'AUTH_REQUIRED'});
  await assert.rejects(ledger.login('ahmed',SECOND),{code:'INVALID_LOGIN'});
  memberToken=(await ledger.login('ahmed',RESET)).token;
  await ledger.deactivateUser(ownerToken,member.id);
  await assert.rejects(ledger.session(memberToken),{code:'AUTH_REQUIRED'});
  await assert.rejects(ledger.login('ahmed',RESET),{code:'INVALID_LOGIN'});
  assert.deepEqual((await pool.query('SELECT action FROM user_admin_events ORDER BY id')).rows.map(x=>x.action),['bootstrap','create','reset_password','deactivate']);
  await assert.rejects(new PgLedger({pool,receipts:store,clock:()=>CLOCK+28_800_000}).session(ownerToken),{code:'AUTH_REQUIRED'});
});

test('unchanged transaction API retains idempotency, integer cents and actor audit including opening balance',async()=>{
  const entry=payload();
  await ledger.setOpening(ownerToken,{account:cash,amount:10.02});
  const out=await Promise.all([ledger.add(ownerToken,entry),ledger.add(ownerToken,entry),ledger.add(ownerToken,entry)]);
  assert.equal(out.filter(x=>x.duplicate).length,2);
  assert.equal((await ledger.accounts(ownerToken)).accounts[0].balance,1027);
  await ledger.void(ownerToken,entry.id);
  assert.deepEqual(await ledger.add(ownerToken,entry),{ok:true,duplicate:true});
  assert.deepEqual((await ledger.transactions(ownerToken)).rows,[]);
  assert.equal((await ledger.accounts(ownerToken)).accounts[0].balance,1002);
  assert.equal((await pool.query('SELECT actor_id FROM account_opening_events')).rows[0].actor_id,owner.id);
  assert.equal((await pool.query('SELECT voided_user_id FROM transactions WHERE id=$1',[entry.id])).rows[0].voided_user_id,owner.id);
});

test('receipt stays private and original writes-disabled mode still works',async()=>{
  const entry=payload({kind:'out',note:'Fixture receipt',images:[jpeg.toString('base64')]});
  await ledger.add(ownerToken,entry);
  await assert.rejects(ledger.receipt(null,entry.id,0),{code:'AUTH_REQUIRED'});
  assert.deepEqual(await ledger.receipt(ownerToken,entry.id,0),jpeg);
  const ro=new PgLedger({pool,receipts:store,clock:()=>CLOCK,writes:false});
  await assert.rejects(ro.void(ownerToken,entry.id),{code:'WRITES_DISABLED'});
  await ledger.void(ownerToken,entry.id);
  await assert.rejects(ledger.receipt(ownerToken,entry.id,0),{code:'NOT_FOUND'});
});

test('HTTP route compatibility, no old auth endpoints; trusted proxy per-client 429 and logout',async t=>{
  const service=httpServer(ledger,{warn:()=>{},error:()=>{}},undefined,undefined,trustedPeers('127.0.0.1'));
  const ready=once(service,'listening');service.listen(0,'127.0.0.1');await ready;
  t.after(()=>new Promise(r=>service.close(r)));
  const base='http://127.0.0.1:'+service.address().port;
  const fetchAPI=(path,{body,token,ip='198.51.100.5'}={})=>fetch(base+path,{method:body?'POST':'GET',headers:{'x-real-ip':ip,...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  assert.deepEqual(await (await fetchAPI('/readyz')).json(),{ok:true,store:'postgres'});
  assert.equal((await fetchAPI('/v1/auth/options')).status,404);
  assert.equal((await fetchAPI('/v1/auth/activate',{body:{}})).status,404);
  for(let i=0;i<10;i++)await fetchAPI('/v1/auth/login',{body:{username:'unknown',password:WRONG}});
  const limited=await fetchAPI('/v1/auth/login',{body:{username:'omar',password:FIRST}});
  assert.equal(limited.status,429); assert.ok(+limited.headers.get('retry-after')>0);
  const r=await fetchAPI('/v1/auth/login',{ip:'198.51.100.9',body:{username:'omar',password:FIRST}});assert.equal(r.status,200);
  const {token}=await r.json();
  assert.equal((await fetchAPI('/v1/accounts',{token})).status,200);
  assert.equal((await fetchAPI('/v1/admin/users',{token})).status,200);
  await fetchAPI('/v1/auth/logout',{token,body:{}});
  assert.equal((await fetchAPI('/v1/auth/session',{token})).status,401);
});
