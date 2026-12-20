import test from 'node:test';
import assert from 'node:assert/strict';
import { APIError, RECONCILE_LABEL, apiFor, baseConfig, cairoDate, emptyServer, latin, parseCents, sourceLabel } from '../src/contract.mjs';
const json = (data,status=200)=>new Response(JSON.stringify(data),{status});
test('parse what people type into a server address, https unless private',async()=>{
  assert.equal(baseConfig('ledger.example').url,'https://ledger.example');
  assert.equal(baseConfig('  ledger.example/  ').url,'https://ledger.example');
  assert.equal(baseConfig('http://172.16.10.1:6099').allowed,true);
  assert.equal(baseConfig('http://127.0.0.1:8099').url,'http://127.0.0.1:8099');
  assert.equal(baseConfig('https://ledger.example').allowed,true);
  assert.throws(()=>baseConfig('http://ledger.example'),{code:'ADDRESS_INSECURE'});
  assert.throws(()=>baseConfig(''),{code:'ADDRESS_EMPTY'});
  assert.throws(()=>baseConfig('https://ledger.example/?a=1'),APIError);
  assert.throws(()=>baseConfig('http://ledger.example').url,APIError);
  assert.throws(()=>baseConfig('https://user:pass@ledger.example'),APIError);
  // A public http address is refused when it is typed; an address that could not pass that check
  // never gets a password sent to it either.
  await assert.rejects(apiFor({url:'http://ledger.example',allowed:false},()=>{throw new Error('unexpected request');}).login('omar','fixture-password'),{code:'INSECURE'});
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
  const a=apiFor(baseConfig('ledger.example'),async(url,o)=>{
    assert.match(url,/\/v1\/auth\/login$/);assert.deepEqual(JSON.parse(o.body),{username:'omar',password:'fixture-password'});return json({code:'INVALID_LOGIN'},401);
  });
  await assert.rejects(a.login('omar','fixture-password'),{code:'INVALID_LOGIN'});
});
test('closing a transaction and opening balances use the backend contract',async()=>{
  const calls=[];
  const a=apiFor(baseConfig('ledger.example'),async (url,opts)=>{calls.push([url,opts.method,opts.headers.authorization,opts.body]);return json({ok:true});});
  await a.opening('fake-token','Cash',123);
  await a.void('fake-token','tx-id');
  assert.deepEqual(calls,[['https://ledger.example/v1/accounts/opening-balance','PUT','Bearer fake-token','{"account":"Cash","amount":1.23}'],['https://ledger.example/v1/transactions/tx-id/void','POST','Bearer fake-token',undefined]]);
});

test('owner-management calls send bearer and expected verbs and endpoints',async()=>{
  const calls=[];let roleBody;
  const a=apiFor(baseConfig('ledger.example'),async(url,o)=>{calls.push([new URL(url).pathname,o.method,o.headers.authorization]);if(o.body)roleBody=o.body;return json({ok:true});});
  await a.users('fixture');await a.createUser('fixture',{username:'member'});await a.resetUser('fixture','one','fixture-password');await a.deactivateUser('fixture','one');await a.changeUserRole('fixture','one','viewer');
  assert.deepEqual(calls,[['/v1/admin/users','GET','Bearer fixture'],['/v1/admin/users','POST','Bearer fixture'],['/v1/admin/users/one/password','PUT','Bearer fixture'],['/v1/admin/users/one/deactivate','POST','Bearer fixture'],['/v1/admin/users/one/role','PATCH','Bearer fixture']]);
  // The role travels in the body, and only the role: the account keeps its identity.
  assert.deepEqual(JSON.parse(roleBody),{role:'viewer'});
});

test('changing the role of an account already created is one patch on that account',async()=>{
  const calls=[];
  const a=apiFor(baseConfig('ledger.example'),async(url,o)=>{calls.push([new URL(url).pathname,o.method,JSON.parse(o.body||'null')]);return json({ok:true,user:{id:'one',username:'ahmed',name:'أحمد',role:'viewer',active:true},changed:true});});
  const out=await a.changeUserRole('fixture','one','viewer');
  assert.equal(out.changed,true);
  assert.deepEqual(calls,[['/v1/admin/users/one/role','PATCH',{role:'viewer'}]]);
});

test('accounts, entry lists and a real delete use the routes the server serves',async()=>{
  const calls=[];const a=apiFor(baseConfig('ledger.example'),async(url,o)=>{calls.push([new URL(url).pathname,o.method,o.headers.authorization,o.body]);return json({ok:true});});
  await a.addAccount('fixture',{name:'خزنة الفرع',opening:1500.5});
  await a.removeAccount('fixture','خزنة الفرع');
  await a.addCategory('fixture','out','بوفيه');
  await a.removeCategory('fixture','out','بوفيه');
  await a.remove('fixture','0b7d6f2e-1c3a-4d5e-8f90-112233445566');
  const enc=encodeURIComponent;
  assert.deepEqual(calls,[
    ['/v1/accounts','POST','Bearer fixture',JSON.stringify({name:'خزنة الفرع',opening:1500.5})],
    ['/v1/accounts/'+enc('خزنة الفرع'),'DELETE','Bearer fixture',undefined],
    ['/v1/categories','POST','Bearer fixture',JSON.stringify({kind:'out',name:'بوفيه'})],
    ['/v1/categories/out/'+enc('بوفيه'),'DELETE','Bearer fixture',undefined],
    ['/v1/transactions/0b7d6f2e-1c3a-4d5e-8f90-112233445566','DELETE','Bearer fixture',undefined],
  ]);
});

test('reconciling an account sends the real balance to its own route',async()=>{
  const calls=[];const a=apiFor(baseConfig('ledger.example'),async(url,o)=>{calls.push([new URL(url).pathname,o.method,o.headers.authorization,o.body]);return json({ok:true});});
  const body={amount:962.5,note:'رسوم نسيتها',id:'0b7d6f2e-1c3a-4d5e-8f90-112233445566'};
  await a.reconcile('fixture','خزنة الفرع',body);
  assert.deepEqual(calls,[['/v1/accounts/'+encodeURIComponent('خزنة الفرع')+'/reconcile','POST','Bearer fixture',JSON.stringify(body)]]);
  // The gap's own label reads in the language the app is in; any other label is the person's own.
  assert.equal(sourceLabel(RECONCILE_LABEL,key=>key==='reconcile.entryName'?'Reconciliation difference':key),'Reconciliation difference');
  assert.equal(sourceLabel('بوفيه',()=>'unused'),'بوفيه');
});

test('editing an entry and its document use the routes the server serves',async()=>{
  const calls=[];const a=apiFor(baseConfig('ledger.example'),async(url,o)=>{calls.push([new URL(url).pathname,o.method,o.headers.authorization,o.body]);return json({ok:true});});
  const id='0b7d6f2e-1c3a-4d5e-8f90-112233445566';
  const fields={kind:'out',cents:2000,date:'2026-12-18',account:'الخزنة',source:'بوفيه',note:'قهوة'};
  await a.edit('fixture',id,fields);
  await a.addReceipt('fixture',id,['/9j/AA==']);
  await a.removeReceipt('fixture',id,0);
  assert.deepEqual(calls,[
    ['/v1/transactions/'+id,'PATCH','Bearer fixture',JSON.stringify(fields)],
    ['/v1/transactions/'+id+'/receipts','POST','Bearer fixture',JSON.stringify({images:['/9j/AA==']})],
    ['/v1/transactions/'+id+'/receipts/0','DELETE','Bearer fixture',undefined],
  ]);
});

test('a PDF document uses the routes the server serves',async()=>{
  const calls=[];const a=apiFor(baseConfig('ledger.example'),async(url,o)=>{calls.push([new URL(url).pathname,o.method,o.headers.authorization,o.body]);return json({ok:true});});
  const id='0b7d6f2e-1c3a-4d5e-8f90-112233445566';
  await a.attachDocument('fixture',id,{name:'invoice.pdf',data:'JVBERi0='});
  await a.removeDocument('fixture',id);
  assert.deepEqual(calls,[
    ['/v1/transactions/'+id+'/document','PUT','Bearer fixture',JSON.stringify({name:'invoice.pdf',data:'JVBERi0='})],
    ['/v1/transactions/'+id+'/document','DELETE','Bearer fixture',undefined],
  ]);
  // The viewer asks for one page at a time, by the same address the app builds.
  assert.equal(a.documentPageURL(id,2),'https://ledger.example/v1/transactions/'+id+'/document/pages/2');
  assert.equal(a.documentURL(id),'https://ledger.example/v1/transactions/'+id+'/document');
});

test('recurring rules use the routes the server serves',async()=>{
  const calls=[];const a=apiFor(baseConfig('ledger.example'),async(url,o)=>{calls.push([new URL(url).pathname,o.method,o.headers.authorization,o.body]);return json({ok:true});});
  const id='0b7d6f2e-1c3a-4d5e-8f90-112233445566';
  const body={id,kind:'out',cents:500000,day:1,account:'الخزنة',source:'إيجار',note:''};
  await a.rules('fixture');
  await a.addRule('fixture',body);
  await a.setRule('fixture',id,false);
  await a.removeRule('fixture',id);
  assert.deepEqual(calls,[
    ['/v1/recurring','GET','Bearer fixture',undefined],
    ['/v1/recurring','POST','Bearer fixture',JSON.stringify(body)],
    ['/v1/recurring/'+id,'PATCH','Bearer fixture',JSON.stringify({active:false})],
    ['/v1/recurring/'+id,'DELETE','Bearer fixture',undefined],
  ]);
});

test('an empty server is detected before the app shows a sign-in form', async () => {
  const asked=[];
  const empty=apiFor(baseConfig('ledger.example'),async(url,o)=>{asked.push(url);return json({ok:true,needsOwner:true});});
  assert.equal(await emptyServer(empty),true);
  assert.deepEqual(asked,['https://ledger.example/v1/auth/bootstrap']);
  const full=apiFor(baseConfig('ledger.example'),async()=>json({ok:true,needsOwner:false}));
  assert.equal(await emptyServer(full),false);
  // An older release has no such route: that means it has users, so the sign-in form is right.
  const older=apiFor(baseConfig('ledger.example'),async()=>json({code:'NOT_FOUND'},404));
  assert.equal(await emptyServer(older),false);
  // No network is not "empty": the sign-in form stays, and nothing is created by accident.
  const offline=apiFor(baseConfig('ledger.example'),async()=>{throw new TypeError('network');});
  assert.equal(await emptyServer(offline),false);
});

test('creating the first owner posts the three fields to the bootstrap route', async () => {
  const calls=[];
  const a=apiFor(baseConfig('ledger.example'),async(url,o)=>{calls.push([url,o.method,JSON.parse(o.body)]);return json({token:'t',username:'owner',role:'owner'},201);});
  const info=await a.firstOwner({username:'Owner',name:'المالك',password:'fixture-password-here'});
  assert.equal(info.role,'owner');
  assert.deepEqual(calls,[['https://ledger.example/v1/auth/bootstrap','POST',{username:'Owner',name:'المالك',password:'fixture-password-here'}]]);
  // A public plain-http address never receives a password, the same rule as signing in.
  await assert.rejects(apiFor({url:'http://ledger.example',allowed:false},()=>{throw new Error('unexpected request');}).firstOwner({username:'a',name:'b',password:'c'}),{code:'INSECURE'});
});
