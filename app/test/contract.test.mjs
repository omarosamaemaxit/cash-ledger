import test from 'node:test';
import assert from 'node:assert/strict';
import { APIError, apiFor, baseConfig, cairoDate, latin, parseCents } from '../src/contract.mjs';
const json = (data,status=200)=>new Response(JSON.stringify(data),{status});
test('configure LAN opt-in and reject HTTP credentials outside local networks',async()=>{
  assert.equal(baseConfig().url,'https://cash.it.nds-technology.com');
  assert.equal(baseConfig('http://172.16.10.1:6099',true).allowed,true);
  assert.equal(baseConfig().allowed,true);
  assert.equal(baseConfig('http://172.16.10.1:6099',false).allowed,false);
  assert.equal(baseConfig('https://ledger.example').allowed,true);
  assert.equal(baseConfig('http://ledger.example').allowed,false);
  assert.throws(()=>baseConfig('https://user:pass@ledger.example'),APIError);
  await assert.rejects(apiFor(baseConfig('http://ledger.example'),()=>{throw new Error('unexpected request');}).login('omar','fixture-password'),{code:'INSECURE'});
});
test('amount parsing uses integer cents and accepts Arabic numerals',()=>{
  assert.equal(parseCents('١٬٢٥٠٫٢٠'),125020);
  assert.equal(parseCents('۰٫۰۱'),1);
  assert.equal(parseCents('0'),0);
  assert.equal(parseCents('12.345'),null);
  assert.equal(parseCents('10000000000'),null);
  assert.equal(latin('٨٦٤٢٠٩٧٥'),'86420975');
});
test('the date rolls over in Cairo rather than UTC',()=>{
  assert.equal(cairoDate(new Date('2026-12-17T23:00:00Z')),'2026-12-18');
});
test('auth sends username/password only and preserves API errors',async()=>{
  const a=apiFor(baseConfig(),async(url,o)=>{
    assert.match(url,/\/v1\/auth\/login$/);assert.deepEqual(JSON.parse(o.body),{username:'omar',password:'fixture-password'});return json({code:'INVALID_LOGIN'},401);
  });
  await assert.rejects(a.login('omar','fixture-password'),{code:'INVALID_LOGIN'});
});
test('closing a transaction and opening balances use the backend contract',async()=>{
  const calls=[];
  const a=apiFor(baseConfig(),async (url,opts)=>{calls.push([url,opts.method,opts.headers.authorization,opts.body]);return json({ok:true});});
  await a.opening('fake-token','Cash',123);
  await a.void('fake-token','tx-id');
  assert.deepEqual(calls,[['https://cash.it.nds-technology.com/v1/accounts/opening-balance','PUT','Bearer fake-token','{"account":"Cash","amount":1.23}'],['https://cash.it.nds-technology.com/v1/transactions/tx-id/void','POST','Bearer fake-token',undefined]]);
});

test('owner-management calls send bearer and expected verbs and endpoints',async()=>{
  const calls=[];const a=apiFor(baseConfig(),async(url,o)=>{calls.push([new URL(url).pathname,o.method,o.headers.authorization]);return json({ok:true});});
  await a.users('fixture');await a.createUser('fixture',{username:'member'});await a.resetUser('fixture','one','fixture-password');await a.deactivateUser('fixture','one');
  assert.deepEqual(calls,[['/v1/admin/users','GET','Bearer fixture'],['/v1/admin/users','POST','Bearer fixture'],['/v1/admin/users/one/password','PUT','Bearer fixture'],['/v1/admin/users/one/deactivate','POST','Bearer fixture']]);
});
