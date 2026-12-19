import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect,migrate } from '../db.mjs';
import { PgLedger } from '../ledger.mjs';
import { DiskReceipts } from '../../src/state.mjs';
import { httpServer } from '../../src/http.mjs';
import { trustedPeers } from '../../src/login-guard.mjs';

// What a person who hosts this repository gets: a clean clone against a database that has never
// held anything. Nothing is seeded, and the app's first run creates the first owner.
// Point PG* at a dedicated empty database and set LEDGER_V2_FRESH_DB=yes to run it.
// Skipped, rather than failing the whole suite, when no dedicated empty database is pointed at.
const enabled=process.env.LEDGER_V2_FRESH_DB==='yes';
if(!enabled)test('fresh install: empty database to first owner',{skip:'set LEDGER_V2_FRESH_DB=yes with PG* pointing at a dedicated empty database'},()=>{});
if(enabled){
const FIRST='First owner fixture lavender harbour';
let pool,store,folder,ledger;

before(async()=>{
  pool=connect();
  assert.equal((await pool.query("SELECT to_regnamespace('ledger') IS NULL AS fresh")).rows[0].fresh,true,'Use a database that has never run these migrations');
  await migrate(pool);
  folder=await mkdtemp(join(tmpdir(),'cash-ledger-fresh-test-'));store=new DiskReceipts(folder);await store.init();
  ledger=new PgLedger({pool,receipts:store,writes:true});
});
after(async()=>{if(pool)await pool.end();if(folder)await rm(folder,{recursive:true,force:true});});

test('a fresh database holds no accounts, no sources, no users and no entries',async()=>{
  for(const table of ['accounts','sources','users','transactions','receipts','sessions','login_counters','recurring_rules'])
    assert.equal((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count,'0',table);
});

test('the server says it still needs its first owner',async()=>{
  assert.deepEqual(await ledger.bootstrapStatus(),{ok:true,needsOwner:true});
});

test('the first run creates the owner, signs them in, and then refuses a second owner',async t=>{
  const service=httpServer(ledger,{warn:()=>{},error:()=>{}},undefined,undefined,trustedPeers('127.0.0.1'));
  const ready=once(service,'listening');service.listen(0,'127.0.0.1');await ready;
  t.after(()=>new Promise(r=>service.close(r)));
  const base='http://127.0.0.1:'+service.address().port;
  const call=(path,{method='GET',body,token}={})=>fetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});

  assert.deepEqual(await (await call('/v1/auth/bootstrap')).json(),{ok:true,needsOwner:true});
  // Nothing works before the owner exists: there is no session to have.
  assert.equal((await call('/v1/accounts')).status,401);
  assert.equal((await call('/v1/auth/login',{method:'POST',body:{username:'anyone',password:FIRST}})).status,401);
  // A weak password is refused here too, before any account exists.
  assert.equal((await call('/v1/auth/bootstrap',{method:'POST',body:{username:'Owner',name:'المالك',password:'12345678'}})).status,400);

  const created=await call('/v1/auth/bootstrap',{method:'POST',body:{username:'Owner',name:'المالك',password:FIRST}});
  assert.equal(created.status,201);
  const session=await created.json();
  assert.equal(session.username,'owner');
  assert.equal(session.role,'owner');
  assert.match(session.token,/^[0-9a-f]{24}\.[0-9a-f]{64}$/);
  assert.deepEqual(await (await call('/v1/auth/bootstrap')).json(),{ok:true,needsOwner:false});

  // The ledger itself is still empty: the app shows an empty ledger, not sample rows.
  const accounts=await (await call('/v1/accounts',{token:session.token})).json();
  assert.deepEqual(accounts,{accounts:[],total:null,sources:[],outSources:[]});
  assert.deepEqual(await (await call('/v1/transactions',{token:session.token})).json(),{rows:[],skipped:0});
  assert.deepEqual((await ledger.users(session.token)).users.map(u=>({username:u.username,role:u.role})),[{username:'owner',role:'owner'}]);

  // A second owner cannot be created through the same door.
  assert.equal((await call('/v1/auth/bootstrap',{method:'POST',body:{username:'second',name:'تاني',password:FIRST}})).status,409);
  assert.deepEqual(await (await call('/v1/auth/bootstrap')).json(),{ok:true,needsOwner:false});

  // Signing in afterwards uses the ordinary route with the same credentials.
  const signIn=await call('/v1/auth/login',{method:'POST',body:{username:'OWNER',password:FIRST}});
  assert.equal(signIn.status,200);
  assert.equal((await signIn.json()).username,'owner');
});
}
