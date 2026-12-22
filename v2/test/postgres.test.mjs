import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile,readdir,writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect,migrate,digest,tx,SUPERSEDED } from '../db.mjs';
import { PgLedger } from '../ledger.mjs';
import { postDue } from '../recurring.mjs';
import { DiskReceipts } from '../../src/state.mjs';
import { httpServer } from '../../src/http.mjs';
import { loadWebApp } from '../../src/webapp.mjs';
import { trustedPeers } from '../../src/login-guard.mjs';
import { allowedPassword } from '../password.mjs';

if(process.env.LEDGER_V2_TEST_DB!=='yes')throw Error('Set LEDGER_V2_TEST_DB=yes only for a dedicated empty Postgres database.');
let pool,store,ledger,folder,ownerToken,memberToken,member,owner;
const FIRST='Fixture cactus lantern boat', SECOND='Another fixture cherry bouquet', RESET='Different fixture maple meadow', WRONG='Incorrect fixture gravel list';
const CLOCK=Date.parse('2026-12-17T23:30:02.123Z');
const jpeg=Buffer.from([255,216,255,224,1,2,255,217]);
const cash='الخزنة', source='تحويل', auditId='a'.repeat(32);
const payload=extra=>({id:randomUUID(),cents:25,date:'2026-12-18',kind:'in',account:cash,source,note:'',images:[],...extra});

// The rows the seed migration created in the release that shipped it. That file now writes
// nothing, so the same rows are written here to stand in for a deployment that already has them.
const LEGACY_SEED=`
  INSERT INTO accounts(name,display_order) VALUES ('الخزنة',1),('حساب الشركة',2),('حساب التدريب',3),('حساب شخصي',4);
  INSERT INTO sources(name,display_order) VALUES ('تحويل',1),('إيداع نقدي',2),('أخرى',3);
  INSERT INTO users(id,display_name,login_label,display_order,role) VALUES
    ('omar','عمر','عمر',1,'owner'),('ahmed','أحمد','أحمد',2,'member'),('member3','العضو الثالث','العضو الثالث',3,'member');`;

before(async()=>{
  pool=connect();
  assert.equal((await pool.query("SELECT to_regnamespace('ledger') IS NULL AS fresh")).rows[0].fresh,true,'Use a new test database');
  // Materialize the previously deployed state: the schema as it shipped, the rows the old seed
  // migration wrote, and the digest that database recorded for it. Upgrading in place must keep
  // every row and still accept the files, which no longer carry those rows.
  await tx(pool,async db=>{
    await db.query('CREATE SCHEMA ledger');
    await db.query('CREATE TABLE schema_migrations(name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    const first=await readFile(new URL('../migrations/001_ledger.sql',import.meta.url),'utf8');
    await db.query(first);await db.query('INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)',['001_ledger.sql',digest(first)]);
    await db.query(LEGACY_SEED);
    await db.query('INSERT INTO schema_migrations(name,sha256) VALUES($1,$2)',['002_fresh_defaults.sql',SUPERSEDED['002_fresh_defaults.sql'][0]]);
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
  const files=(await readdir(new URL('../migrations/',import.meta.url))).filter(s=>/^\d+_[a-z_]+\.sql$/.test(s)).sort();
  assert.deepEqual((await pool.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map(r=>r.name),files);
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
  // Two sign-ins hold two sessions now, so the phone and a browser are signed in at once. Each
  // ends on its own, and neither ends the other.
  assert.equal((await ledger.session(first.token)).username,'omar');
  assert.equal((await ledger.session(ownerToken)).username,'omar');
  await ledger.logout(first.token);
  await assert.rejects(ledger.session(first.token),{code:'AUTH_REQUIRED'});
  assert.equal((await ledger.session(ownerToken)).username,'omar');
});

test('a session that exists before the web release survives it and keeps working',async()=>{
  const sql=await readFile(new URL('../migrations/009_web_sessions.sql',import.meta.url),'utf8');
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('CREATE SCHEMA session_upgrade');
    await client.query('SET LOCAL search_path TO session_upgrade');
    // The shape the table had until now: one row per person, keyed by the person.
    await client.query('CREATE TABLE users(id text PRIMARY KEY)');
    await client.query("INSERT INTO users VALUES('omar')");
    await client.query("CREATE TABLE sessions(user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,token_hash text NOT NULL,expires_at timestamptz NOT NULL)");
    await client.query("INSERT INTO sessions VALUES('omar',$1,now()+interval '1 hour')",['c'.repeat(64)]);
    await client.query(sql);
    const rows=(await client.query('SELECT id,user_id,token_hash FROM sessions')).rows;
    assert.equal(rows.length,1);
    assert.equal(rows[0].user_id,'omar');
    assert.match(rows[0].id,/^s-[a-f0-9]{24}$/);
    // The secret the phone holds is untouched, which is why it stays signed in.
    assert.equal(rows[0].token_hash,'c'.repeat(64));
    // The same person may now hold a second session beside it.
    await client.query("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES('s-000000000001','omar',$1,now()+interval '1 hour')",['d'.repeat(64)]);
    assert.equal((await client.query('SELECT count(*) FROM sessions')).rows[0].count,'2');
    await client.query('ROLLBACK');
  } finally { client.release(); }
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

test('the owner adds and really deletes accounts and both option lists',async()=>{
  // Two lists, kept apart: the same word may sit in each, and each keeps its own order.
  assert.deepEqual((await ledger.accounts(ownerToken)).outSources,[]);
  await ledger.createCategory(ownerToken,{kind:'out',name:'بوفيه'});
  await ledger.createCategory(ownerToken,{kind:'in',name:'مبيعات'});
  await ledger.createCategory(ownerToken,{kind:'in',name:'بوفيه'});
  await assert.rejects(ledger.createCategory(ownerToken,{kind:'out',name:'بوفيه'}),{code:'LIST_ITEM_EXISTS'});
  await assert.rejects(ledger.createCategory(ownerToken,{kind:'sideways',name:'x'}),{code:'LIST_INVALID'});
  await assert.rejects(ledger.createCategory(ownerToken,{kind:'out',name:'   '}),{code:'LIST_INVALID'});
  const lists=await ledger.accounts(ownerToken);
  assert.deepEqual(lists.outSources,['بوفيه']);
  assert.ok(lists.sources.includes('مبيعات')&&lists.sources.includes('بوفيه'));

  // A new account carries the opening balance it was created with.
  const created=await ledger.createAccount(ownerToken,{name:'حساب مؤقت',opening:'120.50'});
  assert.deepEqual(created.account,{name:'حساب مؤقت',opening:12050,balance:12050,entries:0});
  await assert.rejects(ledger.createAccount(ownerToken,{name:'حساب مؤقت',opening:0}),{code:'ACCOUNT_EXISTS'});
  await assert.rejects(ledger.createAccount(ownerToken,{name:'  ',opening:0}),{code:'ACCOUNT_NAME_INVALID'});
  await assert.rejects(ledger.createAccount(ownerToken,{name:'بلا رصيد',opening:'abc'}),{code:'AMOUNT_INVALID'});

  // An expense recorded with a reason from the list and no note.
  const expense={id:randomUUID(),cents:7550,date:'2026-12-18',kind:'out',account:'حساب مؤقت',source:'بوفيه',note:'',images:[jpeg.toString('base64')]};
  await ledger.add(ownerToken,expense);
  await assert.rejects(ledger.add(ownerToken,{id:randomUUID(),cents:100,date:'2026-12-18',kind:'out',account:'حساب مؤقت',source:'',note:'',images:[]}),{code:'INVALID_TRANSACTION'});
  // A reason is a label on the entry: one the owner has since removed from the list still records.
  await assert.doesNotReject(ledger.add(ownerToken,{id:randomUUID(),cents:100,date:'2026-12-18',kind:'out',account:'حساب مؤقت',source:'غير موجود',note:'',images:[]}));
  // Money in is different: its source has to be one the owner keeps in the list.
  await assert.rejects(ledger.add(ownerToken,{id:randomUUID(),cents:100,date:'2026-12-18',kind:'in',account:'حساب مؤقت',source:'غير موجود',note:'',images:[]}),{code:'INVALID_ACCOUNT_OR_SOURCE'});
  assert.deepEqual(await ledger.receipt(ownerToken,expense.id,0),jpeg);
  assert.equal((await ledger.accounts(ownerToken)).accounts.find(a=>a.name==='حساب مؤقت').entries,2);

  // Deleting the account takes the entry and its receipt file with it, and leaves a name behind.
  assert.deepEqual(await ledger.deleteAccount(ownerToken,'حساب مؤقت'),{ok:true,name:'حساب مؤقت'});
  assert.ok(!(await ledger.accounts(ownerToken)).accounts.some(a=>a.name==='حساب مؤقت'));
  assert.ok(!(await ledger.transactions(ownerToken)).rows.some(r=>r.id===expense.id));
  await assert.rejects(ledger.receipt(ownerToken,expense.id,0),{code:'NOT_FOUND'});
  assert.deepEqual((await pool.query('SELECT action,account_name,entries_removed FROM account_admin_events ORDER BY id')).rows.map(r=>[r.action,r.account_name,r.entries_removed]),[['create','حساب مؤقت',null],['delete','حساب مؤقت',2]]);
  await assert.rejects(ledger.deleteAccount(ownerToken,'حساب مؤقت'),{code:'NOT_FOUND'});

  // One entry can be deleted for good as well as voided.
  const single={id:randomUUID(),cents:500,date:'2026-12-18',kind:'in',account:cash,source:'تحويل',note:'',images:[]};
  await ledger.add(ownerToken,single);
  assert.deepEqual(await ledger.deleteEntry(ownerToken,single.id),{ok:true,id:single.id});
  assert.ok(!(await ledger.transactions(ownerToken)).rows.some(r=>r.id===single.id));
  await assert.rejects(ledger.deleteEntry(ownerToken,single.id),{code:'NOT_FOUND'});
  await assert.rejects(ledger.deleteEntry(ownerToken,'nope'),{code:'INVALID_TRANSACTION_ID'});
});

test('a member and a viewer cannot change accounts, lists or delete an entry',async()=>{
  await ledger.createUser(ownerToken,{username:'worker',name:'موظف',password:'Third fixture walnut harbour',role:'member'});
  const workerToken=(await ledger.login('worker','Third fixture walnut harbour')).token;
  await ledger.createUser(ownerToken,{username:'reader',name:'قارئ',password:'Fourth fixture copper meadow',role:'viewer'});
  const readerToken=(await ledger.login('reader','Fourth fixture copper meadow')).token;
  const account=(await ledger.accounts(ownerToken)).accounts[0].name;
  for(const [what,call] of [
    ['createAccount',()=>ledger.createAccount(workerToken,{name:'x',opening:0})],
    ['deleteAccount',()=>ledger.deleteAccount(workerToken,account)],
    ['createCategory',()=>ledger.createCategory(workerToken,{kind:'in',name:'x'})],
    ['deleteCategory',()=>ledger.deleteCategory(workerToken,'in','مبيعات')],
    ['deleteEntry',()=>ledger.deleteEntry(workerToken,auditId)],
  ]) await assert.rejects(call(),{code:'OWNER_ONLY'},what);
  // A viewer is refused as read-only before ownership is even considered.
  await assert.rejects(ledger.deleteEntry(readerToken,auditId),{code:'ROLE_READ_ONLY'});
  // A member can still record an entry that uses a label from the list.
  await ledger.add(workerToken,{id:randomUUID(),cents:900,date:'2026-12-18',kind:'out',account,source:'بوفيه',note:'',images:[]});
  assert.ok((await ledger.transactions(ownerToken)).rows.some(r=>r.source==='بوفيه'));
});

test('a recorded entry stays editable, its document can arrive later, and every change is audited',async()=>{
  const workerToken=(await ledger.login('worker','Third fixture walnut harbour')).token;
  const readerToken=(await ledger.login('reader','Fourth fixture copper meadow')).token;
  const other=Buffer.from([255,216,255,224,9,9,255,217]);
  const account=(await ledger.createAccount(ownerToken,{name:'حساب تعديل',opening:'100.00'})).account.name;
  const balance=async()=>(await ledger.accounts(ownerToken)).accounts.find(a=>a.name===account).balance;
  const entry={id:randomUUID(),cents:1250,date:'2026-12-18',kind:'out',account,source:'بوفيه',note:'قهوة الصبح',images:[jpeg.toString('base64')]};
  await ledger.add(ownerToken,entry);
  assert.equal(await balance(),8750);

  // A member corrects an expense he did not record himself: the amount and the note. The balance
  // follows the entry, and the row says who changed it.
  assert.deepEqual(await ledger.editEntry(workerToken,entry.id,{cents:2000,note:'قهوة وضايفة'}),{ok:true,id:entry.id,changed:true});
  assert.equal(await balance(),8000);
  const row=(await ledger.transactions(ownerToken)).rows.find(r=>r.id===entry.id);
  assert.equal(row.cents,2000);assert.equal(row.note,'قهوة وضايفة');
  assert.equal(row.by,'عمر');assert.equal(row.editedBy,'موظف');assert.ok(row.editedAt);
  const audit=(await pool.query('SELECT action,actor_label,before_json,after_json FROM transaction_edits WHERE transaction_id=$1 ORDER BY id',[entry.id])).rows;
  assert.deepEqual(audit.map(r=>[r.action,r.actor_label]),[['edit','موظف']]);
  assert.deepEqual(audit[0].before_json,{cents:1250,note:'قهوة الصبح'});
  assert.deepEqual(audit[0].after_json,{cents:2000,note:'قهوة وضايفة'});

  // Saving the form without changing anything is not an edit, and writes no history.
  assert.deepEqual(await ledger.editEntry(workerToken,entry.id,{cents:2000}),{ok:true,id:entry.id,changed:false});
  assert.equal((await pool.query('SELECT count(*) FROM transaction_edits WHERE transaction_id=$1',[entry.id])).rows[0].count,'1');

  // The document arrives after the entry: one photo more, read back, then one taken off again.
  assert.deepEqual(await ledger.addReceipt(ownerToken,entry.id,{images:[other.toString('base64')]}),{ok:true,id:entry.id,receipts:2});
  assert.deepEqual(await ledger.receipt(ownerToken,entry.id,0),jpeg);
  assert.deepEqual(await ledger.receipt(ownerToken,entry.id,1),other);
  assert.deepEqual(await ledger.removeReceipt(ownerToken,entry.id,0),{ok:true,id:entry.id,receipts:1});
  // The remaining photo closes the gap: the app asks for a photo by its place, 0..count-1.
  assert.deepEqual(await ledger.receipt(ownerToken,entry.id,0),other);
  await assert.rejects(ledger.receipt(ownerToken,entry.id,1),{code:'NOT_FOUND'});
  await assert.rejects(ledger.addReceipt(ownerToken,entry.id,{images:Array(4).fill(other.toString('base64'))}),{code:'TOO_MANY_RECEIPTS'});

  // Money in keeps its documents like money out: the kind may change while one is attached, and
  // a photo may arrive on an entry that is money in.
  await ledger.editEntry(ownerToken,entry.id,{kind:'in',source:'تحويل'});
  assert.equal(await balance(),12000);
  assert.deepEqual(await ledger.receipt(ownerToken,entry.id,0),other);
  assert.deepEqual(await ledger.addReceipt(ownerToken,entry.id,{images:[jpeg.toString('base64')]}),{ok:true,id:entry.id,receipts:2});
  await assert.rejects(ledger.addReceipt(ownerToken,entry.id,{images:Array(4).fill(other.toString('base64'))}),{code:'TOO_MANY_RECEIPTS'});
  await assert.rejects(ledger.addReceipt(ownerToken,entry.id,{images:[]}),{code:'INVALID_IMAGE'});

  // Refusals: a viewer never writes, and a voided entry is not part of the ledger any more.
  await assert.rejects(ledger.editEntry(readerToken,entry.id,{cents:500}),{code:'ROLE_READ_ONLY'});
  await assert.rejects(ledger.removeReceipt(readerToken,entry.id,0),{code:'ROLE_READ_ONLY'});
  await assert.rejects(ledger.editEntry(workerToken,entry.id,{cents:0}),{code:'INVALID_TRANSACTION'});
  await assert.rejects(ledger.editEntry(workerToken,entry.id,{date:'2099-01-01'}),{code:'INVALID_TRANSACTION'});
  await assert.rejects(ledger.editEntry(workerToken,entry.id,{account:'لا يوجد'}),{code:'ACCOUNT_UNKNOWN'});
  await assert.rejects(ledger.editEntry(workerToken,randomUUID(),{cents:500}),{code:'NOT_FOUND'});
  await assert.rejects(ledger.editEntry(workerToken,'nope',{cents:500}),{code:'INVALID_TRANSACTION_ID'});
  await ledger.void(ownerToken,entry.id);
  await assert.rejects(ledger.editEntry(workerToken,entry.id,{cents:500}),{code:'ENTRY_VOIDED'});

  // The history outlives the entry: a real delete takes the entry, not what was done to it.
  await ledger.deleteEntry(ownerToken,entry.id);
  assert.equal((await pool.query('SELECT count(*) FROM transaction_edits WHERE transaction_id=$1',[entry.id])).rows[0].count,'5');
  await ledger.deleteAccount(ownerToken,account);

  // An entry recorded by the old actor, the way a database that predates this release holds them:
  // still editable now, and it keeps the actor it was recorded with.
  const legacyLiveId='b'.repeat(32);
  await pool.query(`INSERT INTO transactions(id,booking_date,kind,amount_cents,account_id,source_name,note,recorded_by,recorded_user_id,recorded_at)
    SELECT $1,'2026-12-16','out',4100,id,'بوفيه','حركة قديمة','Old actor','omar',$2 FROM accounts WHERE display_order=4`,[legacyLiveId,new Date(CLOCK)]);
  await ledger.editEntry(ownerToken,legacyLiveId,{note:'عُدّلت بعد الترقية'});
  const legacy=(await pool.query('SELECT note,recorded_user_id,edited_by FROM transactions WHERE id=$1',[legacyLiveId])).rows[0];
  assert.equal(legacy.note,'عُدّلت بعد الترقية');
  assert.equal(legacy.recorded_user_id,'omar');
  assert.equal(legacy.edited_by,'عمر');
  // A voided row from that same database is still refused, exactly as a voided row here is.
  await assert.rejects(ledger.editEntry(ownerToken,auditId,{note:'x'}),{code:'ENTRY_VOIDED'});
});

test('a PDF document on an entry: attached, read as pages, replaced, removed, and audited',async()=>{
  const workerToken=(await ledger.login('worker','Third fixture walnut harbour')).token;
  const readerToken=(await ledger.login('reader','Fourth fixture copper meadow')).token;
  const pdf=readFileSync(new URL('./fixtures/sample.pdf',import.meta.url));
  const data=pdf.toString('base64');
  const account=(await ledger.accounts(ownerToken)).accounts.find(a=>a.name===cash).name;
  const documentOf=async id=>(await ledger.transactions(ownerToken)).rows.find(r=>r.id===id).document;
  const entry={id:randomUUID(),cents:3300,date:'2026-12-18',kind:'out',account,source:'بوفيه',note:'فاتورة ورق',images:[]};
  await ledger.add(ownerToken,entry);

  // A member attaches it; the entry then says what it holds.
  const attached=await ledger.attachDocument(workerToken,entry.id,{name:'invoice-2291.pdf',data});
  assert.equal(attached.pages,1);assert.equal(attached.rendered,1);
  assert.deepEqual(await documentOf(entry.id),{name:'invoice-2291.pdf',pages:1,rendered:1,size:pdf.length});

  // The original comes back byte for byte, and page one comes back as a JPEG the app can show.
  const original=await ledger.document(ownerToken,entry.id);
  assert.equal(original.name,'invoice-2291.pdf');
  assert.ok(original.bytes.equals(pdf));
  const page=await ledger.documentPage(ownerToken,entry.id,1);
  assert.equal(page[0],255);assert.equal(page[1],216);assert.ok(page.length>1000);
  await assert.rejects(ledger.documentPage(ownerToken,entry.id,2),{code:'NOT_FOUND'});
  await assert.rejects(ledger.document(null,entry.id),{code:'AUTH_REQUIRED'});
  // A viewer may read the document and may not touch it.
  assert.ok((await ledger.documentPage(readerToken,entry.id,1)).length>1000);
  await assert.rejects(ledger.attachDocument(readerToken,entry.id,{name:'x.pdf',data}),{code:'ROLE_READ_ONLY'});
  await assert.rejects(ledger.removeDocument(readerToken,entry.id),{code:'ROLE_READ_ONLY'});

  // Attaching again replaces it, and the audit says so.
  await ledger.attachDocument(ownerToken,entry.id,{name:'invoice-2291-v2.pdf',data});
  assert.equal((await documentOf(entry.id)).name,'invoice-2291-v2.pdf');

  // A file that is not a PDF never reaches the ledger.
  await assert.rejects(ledger.attachDocument(ownerToken,entry.id,{name:'x.pdf',data:Buffer.from('this is not a pdf').toString('base64')}),{code:'INVALID_DOCUMENT'});
  await assert.rejects(ledger.attachDocument(ownerToken,entry.id,{name:'x.pdf',data:''}),{code:'INVALID_DOCUMENT'});

  // A PDF belongs to money in as well: the kind may change while one is attached, and one may be
  // attached to an entry that already is money in.
  await ledger.editEntry(ownerToken,entry.id,{kind:'in',source:'تحويل'});
  assert.equal((await documentOf(entry.id)).name,'invoice-2291-v2.pdf');
  await ledger.removeDocument(ownerToken,entry.id);
  assert.equal(await documentOf(entry.id),null);
  await assert.rejects(ledger.documentPage(ownerToken,entry.id,1),{code:'NOT_FOUND'});
  await ledger.attachDocument(ownerToken,entry.id,{name:'income-invoice.pdf',data});
  assert.equal((await documentOf(entry.id)).name,'income-invoice.pdf');
  assert.ok((await ledger.documentPage(ownerToken,entry.id,1)).length>1000);
  await ledger.editEntry(ownerToken,entry.id,{kind:'out',source:'بوفيه'});

  // Who did what, in order.
  const audit=(await pool.query("SELECT action,actor_label FROM transaction_edits WHERE transaction_id=$1 AND action LIKE 'document%' ORDER BY id",[entry.id])).rows;
  assert.deepEqual(audit.map(r=>[r.action,r.actor_label]),[['document_attach','موظف'],['document_replace','عمر'],['document_remove','عمر'],['document_attach','عمر']]);

  // Deleting the entry for good takes the document and its pages with it.
  await ledger.attachDocument(ownerToken,entry.id,{name:'again.pdf',data});
  await ledger.deleteEntry(ownerToken,entry.id);
  assert.equal((await pool.query('SELECT count(*) FROM entry_documents WHERE transaction_id=$1',[entry.id])).rows[0].count,'0');
  assert.equal((await pool.query('SELECT count(*) FROM document_pages WHERE transaction_id=$1',[entry.id])).rows[0].count,'0');

  // A voided entry has no document to read.
  const voided={id:randomUUID(),cents:100,date:'2026-12-18',kind:'out',account,source:'بوفيه',note:'x',images:[]};
  await ledger.add(ownerToken,voided);
  await ledger.attachDocument(ownerToken,voided.id,{name:'v.pdf',data});
  await ledger.void(ownerToken,voided.id);
  await assert.rejects(ledger.document(ownerToken,voided.id),{code:'NOT_FOUND'});
  await assert.rejects(ledger.documentPage(ownerToken,voided.id,1),{code:'NOT_FOUND'});
});

test('the edit and document routes are served, and a viewer or a signed-out caller is refused',async t=>{
  const service=httpServer(ledger,{warn:()=>{},error:()=>{}},undefined,undefined,trustedPeers('127.0.0.1'));
  const ready=once(service,'listening');service.listen(0,'127.0.0.1');await ready;
  t.after(()=>new Promise(r=>service.close(r)));
  const base='http://127.0.0.1:'+service.address().port;
  const call=(path,{method='GET',body,token}={})=>fetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const workerToken=(await ledger.login('worker','Third fixture walnut harbour')).token;
  const readerToken=(await ledger.login('reader','Fourth fixture copper meadow')).token;
  const account=(await ledger.accounts(ownerToken)).accounts[0].name;
  const id=randomUUID();
  assert.equal((await call('/v1/transactions',{method:'POST',token:workerToken,body:{id,cents:700,date:'2026-12-18',kind:'out',account,source:'بوفيه',note:'',images:[]}})).status,201);
  assert.equal((await call('/v1/transactions/'+id,{method:'PATCH',body:{cents:900}})).status,401);
  assert.equal((await call('/v1/transactions/'+id,{method:'PATCH',token:readerToken,body:{cents:900}})).status,403);
  const patched=await call('/v1/transactions/'+id,{method:'PATCH',token:workerToken,body:{cents:900}});
  assert.equal(patched.status,200);assert.equal((await patched.json()).changed,true);
  const added=await call('/v1/transactions/'+id+'/receipts',{method:'POST',token:workerToken,body:{images:[jpeg.toString('base64')]}});
  assert.equal(added.status,201);assert.equal((await added.json()).receipts,1);
  assert.equal((await call('/v1/transactions/'+id+'/receipts/0',{token:workerToken})).status,200);
  assert.equal((await call('/v1/transactions/'+id+'/receipts/0',{method:'DELETE',token:readerToken})).status,403);
  assert.equal((await call('/v1/transactions/'+id+'/receipts/0',{method:'DELETE',token:workerToken})).status,200);
  assert.equal((await call('/v1/transactions/'+id+'/receipts/0',{method:'DELETE',token:workerToken})).status,404);
  // The document routes answer, and a viewer or a signed-out caller gets nothing.
  const pdf=readFileSync(new URL('./fixtures/sample.pdf',import.meta.url)).toString('base64');
  assert.equal((await call('/v1/transactions/'+id+'/document',{method:'PUT',body:{name:'i.pdf',data:pdf}})).status,401);
  assert.equal((await call('/v1/transactions/'+id+'/document',{method:'PUT',token:readerToken,body:{name:'i.pdf',data:pdf}})).status,403);
  const put=await call('/v1/transactions/'+id+'/document',{method:'PUT',token:workerToken,body:{name:'i.pdf',data:pdf}});
  assert.equal(put.status,201);assert.equal((await put.json()).rendered,1);
  const file=await call('/v1/transactions/'+id+'/document',{token:workerToken});
  assert.equal(file.status,200);assert.equal(file.headers.get('content-type'),'application/pdf');
  const page=await call('/v1/transactions/'+id+'/document/pages/1',{token:workerToken});
  assert.equal(page.status,200);assert.equal(page.headers.get('content-type'),'image/jpeg');
  assert.equal((await call('/v1/transactions/'+id+'/document/pages/9',{token:workerToken})).status,404);
  assert.equal((await call('/v1/transactions/'+id+'/document',{method:'DELETE',token:readerToken})).status,403);
  assert.equal((await call('/v1/transactions/'+id+'/document',{method:'DELETE',token:workerToken})).status,200);
  await ledger.deleteEntry(ownerToken,id);
});

test('reconciling an account records the gap as one ordinary entry, and never hides it',async()=>{
  const account=(await ledger.createAccount(ownerToken,{name:'حساب التسوية',opening:1000})).account;
  assert.equal(account.balance,100000);
  const rows=async()=>(await ledger.transactions(ownerToken)).rows.filter(r=>r.account==='حساب التسوية');
  // The real balance is below what the ledger holds: the gap is money out, dated today in Cairo.
  const down=await ledger.reconcile(ownerToken,'حساب التسوية',{amount:962.5,note:'رسوم نسيتها'});
  assert.deepEqual({changed:down.changed,difference:down.difference,balance:down.balance},{changed:true,difference:-3750,balance:96250});
  const first=await rows();
  assert.equal(first.length,1);
  assert.deepEqual({kind:first[0].kind,cents:first[0].cents,source:first[0].source,note:first[0].note,date:first[0].date,by:first[0].by},
    {kind:'out',cents:3750,source:'فرق تسوية',note:'رسوم نسيتها',date:'2026-12-18',by:'عمر'});
  assert.equal((await ledger.accounts(ownerToken)).accounts.find(a=>a.name==='حساب التسوية').balance,96250);
  // The same figure again is not a gap: nothing is written, and nothing is hidden either.
  const same=await ledger.reconcile(ownerToken,'حساب التسوية',{amount:962.5});
  assert.equal(same.changed,false);assert.equal(same.entry,null);
  assert.equal((await rows()).length,1);
  // A second gap is a second entry, the other way, and the balance lands on the figure he typed.
  const up=await ledger.reconcile(ownerToken,'حساب التسوية',{amount:'1000.00'});
  assert.equal(up.changed,true);assert.equal(up.difference,3750);
  const both=await rows();
  assert.equal(both.length,2);
  assert.equal(both.find(r=>r.kind==='in').cents,3750);
  // It stays an ordinary entry: editable afterwards, and its label is not one of the owner's lists.
  await ledger.editEntry(ownerToken,both.find(r=>r.kind==='in').id,{note:'فرق البنك'});
  assert.equal((await rows()).find(r=>r.kind==='in').note,'فرق البنك');
  const lists=await ledger.accounts(ownerToken);
  assert.ok(!lists.sources.includes('فرق تسوية')&&!lists.outSources.includes('فرق تسوية'));
  // One id, one reconciliation. Something else lands afterwards, so the same figure is a gap
  // again; the retry carries the same id and writes nothing a second time.
  const id=randomUUID();
  assert.equal((await ledger.reconcile(ownerToken,'حساب التسوية',{amount:900,id})).changed,true);
  await ledger.add(ownerToken,{id:randomUUID(),cents:100,date:'2026-12-18',kind:'out',account:'حساب التسوية',source:'بوفيه',note:'',images:[]});
  assert.equal((await ledger.reconcile(ownerToken,'حساب التسوية',{amount:900,id})).duplicate,true);
  assert.equal((await rows()).length,4);
  // Anything the ledger cannot hold is refused, never rounded into a silent difference.
  await assert.rejects(ledger.reconcile(ownerToken,'حساب التسوية',{amount:0.001}),{code:'AMOUNT_INVALID'});
  await assert.rejects(ledger.reconcile(ownerToken,'لا يوجد',{amount:5}),{code:'ACCOUNT_UNKNOWN'});
  await assert.rejects(ledger.reconcile(ownerToken,'حساب التسوية',{amount:5,note:'x'.repeat(501)}),{code:'INVALID_TRANSACTION'});
});

test('an account with no opening balance cannot be reconciled, and a viewer never can',async()=>{
  await ledger.createAccount(ownerToken,{name:'حساب بلا افتتاحي',opening:0});
  // The shape a deployment from before the opening balance was set: there is no balance to compare.
  await pool.query("UPDATE accounts SET opening_cents=NULL WHERE name='حساب بلا افتتاحي'");
  await assert.rejects(ledger.reconcile(ownerToken,'حساب بلا افتتاحي',{amount:10}),{code:'RECONCILE_NO_OPENING'});
  assert.equal((await ledger.transactions(ownerToken)).rows.filter(r=>r.account==='حساب بلا افتتاحي').length,0);
  await assert.rejects(ledger.reconcile(null,'حساب بلا افتتاحي',{amount:10}),{code:'AUTH_REQUIRED'});
  const readerToken=(await ledger.login('reader','Fourth fixture copper meadow')).token;
  await assert.rejects(ledger.reconcile(readerToken,'حساب التسوية',{amount:10}),{code:'ROLE_READ_ONLY'});
  // A member reconciles exactly as the owner does, and the entry carries their name.
  const workerToken=(await ledger.login('worker','Third fixture walnut harbour')).token;
  const out=await ledger.reconcile(workerToken,'حساب التسوية',{amount:1234});
  assert.equal(out.changed,true);
  assert.equal((await ledger.transactions(ownerToken)).rows.find(r=>r.id===out.entry.id).by,'موظف');
  assert.equal((await ledger.accounts(ownerToken)).accounts.find(a=>a.name==='حساب التسوية').balance,123400);
});

test('the reconcile route is served, and a signed-out or read-only caller is refused',async t=>{
  const service=httpServer(ledger,{warn:()=>{},error:()=>{}},undefined,undefined,trustedPeers('127.0.0.1'));
  const ready=once(service,'listening');service.listen(0,'127.0.0.1');await ready;
  t.after(()=>new Promise(r=>service.close(r)));
  const base='http://127.0.0.1:'+service.address().port;
  const call=(path,{method='GET',body,token}={})=>fetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const workerToken=(await ledger.login('worker','Third fixture walnut harbour')).token;
  const readerToken=(await ledger.login('reader','Fourth fixture copper meadow')).token;
  // The account's name travels percent-encoded, because it is Arabic.
  const path='/v1/accounts/'+encodeURIComponent('حساب التسوية')+'/reconcile';
  assert.equal((await call(path,{method:'POST',body:{amount:1500}})).status,401);
  assert.equal((await call(path,{method:'POST',token:readerToken,body:{amount:1500}})).status,403);
  const ok=await call(path,{method:'POST',token:workerToken,body:{amount:1500,note:'جرد'}});
  assert.equal(ok.status,200);
  const body=await ok.json();
  assert.equal(body.changed,true);
  assert.equal(body.balance,150000);
  assert.equal(body.entry.label,'فرق تسوية');
  const row=(await ledger.transactions(ownerToken)).rows.find(r=>r.id===body.entry.id);
  assert.equal(row.note,'جرد');
  assert.equal((await ledger.accounts(ownerToken)).accounts.find(a=>a.name==='حساب التسوية').balance,150000);
});

test('everybody hears what somebody else recorded, and nobody hears their own',async()=>{
  const workerToken=(await ledger.login('worker','Third fixture walnut harbour')).token;
  const readerToken=(await ledger.login('reader','Fourth fixture copper meadow')).token;
  const unread=async token=>(await ledger.notifications(token)).unread;
  const counts=async()=>[await unread(ownerToken),await unread(workerToken),await unread(readerToken)];
  const [owner0,worker0,reader0]=await counts();
  // The owner's entry reaches the two people who did not record it, and not the owner himself.
  await ledger.add(ownerToken,{id:randomUUID(),cents:100,date:'2026-12-18',kind:'out',account:'حساب التسوية',source:'بوفيه',note:'',images:[]});
  assert.deepEqual(await counts(),[owner0,worker0+1,reader0+1]);
  const ownerNote=(await ledger.notifications(workerToken)).items[0];
  assert.deepEqual({action:ownerNote.action,actor:ownerNote.actor,kind:ownerNote.kind,cents:ownerNote.cents},
    {action:'add',actor:'عمر',kind:'out',cents:100});
  // A member's entry reaches the owner and the viewer, saying who recorded it and what it was.
  const id=randomUUID();
  await ledger.add(workerToken,{id,cents:2500,date:'2026-12-18',kind:'out',account:'حساب التسوية',source:'بوفيه',note:'غدا الفريق',images:[]});
  assert.deepEqual(await counts(),[owner0+1,worker0+1,reader0+2]);
  const note=(await ledger.notifications(ownerToken)).items[0];
  assert.deepEqual({action:note.action,entryId:note.entryId,actor:note.actor,kind:note.kind,cents:note.cents,account:note.account,note:note.note,seen:note.seen},
    {action:'add',entryId:id,actor:'موظف',kind:'out',cents:2500,account:'حساب التسوية',note:'غدا الفريق',seen:false});
  // An edit to that entry is a second note, carrying the figure it now holds.
  await ledger.editEntry(workerToken,id,{cents:2600});
  const edited=(await ledger.notifications(ownerToken)).items[0];
  assert.deepEqual({action:edited.action,entryId:edited.entryId,cents:edited.cents},{action:'edit',entryId:id,cents:2600});
  assert.equal((await ledger.notifications(readerToken)).items[0].action,'edit');
  // Saving a form that changed nothing is not an edit, and not a note either.
  const quiet=await counts();
  await ledger.editEntry(workerToken,id,{cents:2600});
  assert.deepEqual(await counts(),quiet);
  // Each person opens their own list: a viewer reads their notes like anybody else, and signing
  // out is the only thing that stops it.
  await assert.rejects(ledger.notifications(null),{code:'AUTH_REQUIRED'});
  await assert.rejects(ledger.readNotifications(null,{}),{code:'AUTH_REQUIRED'});
  const opened=await ledger.readNotifications(workerToken,{});
  assert.equal(opened.unread,0);
  assert.equal((await ledger.notifications(workerToken)).items[0].seen,true);
  // Reading one person's list leaves everybody else's unread count alone.
  assert.equal((await ledger.notifications(ownerToken)).items[0].seen,false);
  assert.equal((await ledger.notifications(readerToken)).items[0].seen,false);
  // A member's reconciliation is an entry too, so it is told as well.
  const gap=await ledger.reconcile(workerToken,'حساب التسوية',{amount:2000,note:'جرد'});
  const reconciled=(await ledger.notifications(ownerToken)).items[0];
  assert.deepEqual({action:reconciled.action,entryId:reconciled.entryId,actor:reconciled.actor,note:reconciled.note},
    {action:'add',entryId:gap.entry.id,actor:'موظف',note:'جرد'});
  // The note outlives the entry it describes, the way the audit rows do.
  await ledger.deleteEntry(ownerToken,id);
  assert.ok((await ledger.notifications(ownerToken)).items.some(n=>n.entryId===id));
});

test('the notifications routes are served, and each person reads only their own list',async t=>{
  const service=httpServer(ledger,{warn:()=>{},error:()=>{}},undefined,undefined,trustedPeers('127.0.0.1'));
  const ready=once(service,'listening');service.listen(0,'127.0.0.1');await ready;
  t.after(()=>new Promise(r=>service.close(r)));
  const base='http://127.0.0.1:'+service.address().port;
  const call=(path,{method='GET',body,token}={})=>fetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const workerToken=(await ledger.login('worker','Third fixture walnut harbour')).token;
  assert.equal((await call('/v1/notifications')).status,401);
  // A member and a viewer each get their own list, with their own count.
  const worker=await call('/v1/notifications',{token:workerToken});
  assert.equal(worker.status,200);
  const workerBody=await worker.json();
  assert.ok(Array.isArray(workerBody.items)&&typeof workerBody.unread==='number');
  assert.ok(workerBody.items.every(n=>n.actor!=='موظف'));
  const list=await call('/v1/notifications',{token:ownerToken});
  assert.equal(list.status,200);
  const body=await list.json();
  assert.ok(Array.isArray(body.items)&&typeof body.unread==='number');
  assert.equal(body.items[0].actor,'موظف');
  const read=await call('/v1/notifications/read',{method:'POST',token:ownerToken,body:{}});
  assert.equal(read.status,200);
  assert.equal((await read.json()).unread,0);
  // The member's badge is untouched by the owner reading his own.
  assert.equal((await (await call('/v1/notifications',{token:workerToken})).json()).unread,workerBody.unread);
});

test('recurring rules post themselves from the server, once per month, and stop with their account',async()=>{
  const accounts=await ledger.accounts(ownerToken);
  const account=accounts.accounts[0].name;
  const id=randomUUID();
  // Written on 2026-12-18 for the 1st: its first posting is January, not a back-dated December.
  await ledger.addRule(ownerToken,{id,kind:'out',cents:500000,day:1,account,source:'إيجار',note:'إيجار المخزن'});
  assert.ok(!(await ledger.transactions(ownerToken)).rows.some(r=>r.recurring));
  const january=Date.parse('2027-01-01T09:00:00Z');
  const first=await postDue(pool,{now:january});
  assert.equal(first.posted,1);
  const posted=(await ledger.transactions(ownerToken)).rows.filter(r=>r.recurring);
  assert.equal(posted.length,1);
  assert.equal(posted[0].date,'2027-01-01');
  assert.equal(posted[0].cents,500000);
  assert.equal(posted[0].account,account);
  assert.equal(posted[0].source,'إيجار');
  assert.equal(posted[0].by,'');
  // A second pass the same day posts nothing: one entry per rule per month.
  assert.equal((await postDue(pool,{now:january})).posted,0);
  assert.equal((await ledger.transactions(ownerToken)).rows.filter(r=>r.recurring).length,1);
  const listed=(await ledger.rules(ownerToken)).rules;
  assert.equal(listed.length,1);
  assert.equal(listed[0].lastPosted,'2027-01-01');
  assert.equal(listed[0].active,true);

  // Pausing stops it; resuming posts the month it is due in, on the poster's next pass.
  await ledger.setRule(ownerToken,id,{active:false});
  assert.equal((await postDue(pool,{now:Date.parse('2027-02-02T09:00:00Z')})).posted,0);
  // Resuming itself posts what is due at that moment, and this ledger's clock is still December,
  // so nothing is owed yet: the February pass is what posts February.
  await ledger.setRule(ownerToken,id,{active:true});
  assert.equal((await ledger.transactions(ownerToken)).rows.filter(r=>r.recurring).length,1);
  assert.equal((await postDue(pool,{now:Date.parse('2027-02-02T09:00:00Z')})).posted,1);
  assert.equal((await ledger.transactions(ownerToken)).rows.filter(r=>r.recurring).length,2);

  // Deleting the rule keeps what it already recorded, marked as recurring.
  await ledger.deleteRule(ownerToken,id);
  assert.deepEqual((await ledger.rules(ownerToken)).rules,[]);
  assert.equal((await ledger.transactions(ownerToken)).rows.filter(r=>r.recurring).length,2);

  // The account goes away: the rule stops itself and says why, instead of failing every pass.
  const spare=await ledger.createAccount(ownerToken,{name:'حساب متكرر',opening:0});
  const orphan=randomUUID();
  await ledger.addRule(ownerToken,{id:orphan,kind:'in',cents:2500,day:10,account:spare.account.name,source:'تحويل',note:''});
  await ledger.deleteAccount(ownerToken,spare.account.name);
  const after=await postDue(pool,{now:Date.parse('2027-02-10T09:00:00Z')});
  assert.equal(after.paused,1);
  const stopped=(await ledger.rules(ownerToken)).rules.find(r=>r.id===orphan);
  assert.equal(stopped.active,false);
  assert.equal(stopped.pausedReason,'account_deleted');
  assert.equal(stopped.accountGone,true);
  await assert.rejects(ledger.setRule(ownerToken,orphan,{active:true}),{code:'RULE_ACCOUNT_GONE'});

  // With ledger writes disabled the rules wait instead of posting into a closed ledger.
  assert.deepEqual(await postDue(pool,{now:Date.parse('2027-03-01T09:00:00Z'),writes:false}),{skipped:'WRITES_DISABLED',rules:0,posted:0,paused:0,missed:0});

  // Rules are the owner's, like the accounts and the two lists.
  const workerToken=(await ledger.login('worker','Third fixture walnut harbour')).token;
  const readerToken=(await ledger.login('reader','Fourth fixture copper meadow')).token;
  await assert.rejects(ledger.addRule(workerToken,{id:randomUUID(),kind:'out',cents:100,day:1,account,source:'',note:'x'}),{code:'OWNER_ONLY'});
  await assert.rejects(ledger.addRule(readerToken,{id:randomUUID(),kind:'out',cents:100,day:1,account,source:'',note:'x'}),{code:'ROLE_READ_ONLY'});
  await assert.rejects(ledger.addRule(ownerToken,{id:randomUUID(),kind:'out',cents:100,day:32,account,source:'',note:'x'}),{code:'INVALID_RULE'});
  await assert.rejects(ledger.addRule(ownerToken,{id:randomUUID(),kind:'in',cents:100,day:1,account,source:'',note:'x'}),{code:'INVALID_RULE'});
  await assert.rejects(ledger.addRule(ownerToken,{id:randomUUID(),kind:'in',cents:100,day:1,account:'لا يوجد',source:'تحويل',note:''}),{code:'ACCOUNT_UNKNOWN'});
  await assert.rejects(ledger.addRule(ownerToken,{id:randomUUID(),kind:'in',cents:100,day:1,account,source:'غير موجود',note:''}),{code:'INVALID_ACCOUNT_OR_SOURCE'});
  assert.equal((await ledger.rules(workerToken)).rules.length>=0,true);
});

test('the recurring routes are served and a signed-out caller gets nothing',async t=>{
  const service=httpServer(ledger,{warn:()=>{},error:()=>{}},undefined,undefined,trustedPeers('127.0.0.1'));
  const ready=once(service,'listening');service.listen(0,'127.0.0.1');await ready;
  t.after(()=>new Promise(r=>service.close(r)));
  const base='http://127.0.0.1:'+service.address().port;
  const call=(path,{method='GET',body,token}={})=>fetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal((await call('/v1/recurring')).status,401);
  const list=await call('/v1/recurring',{token:ownerToken});
  assert.equal(list.status,200);
  assert.ok(Array.isArray((await list.json()).rules));
  const account=(await ledger.accounts(ownerToken)).accounts[0].name;
  const created=await call('/v1/recurring',{method:'POST',token:ownerToken,body:{id:randomUUID(),kind:'out',cents:1000,day:15,account,source:'',note:'حركة متكررة'}});
  assert.equal(created.status,201);
  const rid=(await created.json()).id;
  assert.equal((await call('/v1/recurring/'+rid,{method:'PATCH',token:ownerToken,body:{active:false}})).status,200);
  assert.equal((await call('/v1/recurring/'+rid,{method:'DELETE',token:ownerToken})).status,200);
  assert.equal((await call('/v1/recurring/'+rid,{method:'DELETE',token:ownerToken})).status,404);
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
  // A deployment that already has its owner says so, and refuses to create another through the
  // first-run door the app uses on an empty server.
  assert.deepEqual(await (await fetchAPI('/v1/auth/bootstrap')).json(),{ok:true,needsOwner:false});
  assert.equal((await fetchAPI('/v1/auth/bootstrap',{ip:'198.51.100.7',body:{username:'another',name:'تاني',password:FIRST}})).status,409);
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

test('the browser build is served beside the API, and a browser signs in with a cookie',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'cash-ledger-web-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  await writeFile(join(folder,'index.html'),'<!doctype html><html lang="ar"><body><div id="root"></div></body></html>');
  await writeFile(join(folder,'bundle.js'),'console.log("ledger");');
  const web=loadWebApp(folder);
  assert.ok(web,'the build is loaded from its two files');
  const service=httpServer(ledger,{warn:()=>{},error:()=>{}},undefined,undefined,trustedPeers('127.0.0.1'),web);
  const ready=once(service,'listening');service.listen(0,'127.0.0.1');await ready;
  t.after(()=>new Promise(r=>service.close(r)));
  const base='http://127.0.0.1:'+service.address().port;

  // The page, its bundle, and the root that sends a browser to the app.
  const page=await fetch(base+'/app');
  assert.equal(page.status,200);
  assert.match(page.headers.get('content-type'),/text\/html/);
  assert.match(page.headers.get('content-security-policy'),/default-src 'none'/);
  assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  const bundle=await fetch(base+'/app/bundle.js');
  assert.equal(bundle.status,200);
  assert.equal(bundle.headers.get('content-type'),'text/javascript; charset=utf-8');
  assert.equal((await fetch(base+'/app/bundle.js',{headers:{'if-none-match':bundle.headers.get('etag')}})).status,304);
  assert.equal((await fetch(base+'/',{redirect:'manual'})).status,302);
  // The policy page and the API keep the routes they had.
  const privacy=await fetch(base+'/privacy');
  assert.equal(privacy.status,200);
  assert.match(privacy.headers.get('content-type'),/text\/html/);
  assert.equal((await fetch(base+'/v1/accounts')).status,401);
  assert.equal((await fetch(base+'/nope')).status,404);

  // Signing in from a browser: the token stays out of the reply and arrives as an HttpOnly cookie.
  const login=await fetch(base+'/v1/auth/login',{method:'POST',headers:{'content-type':'application/json','x-cash-ledger-client':'web'},body:JSON.stringify({username:'worker',password:'Third fixture walnut harbour'})});
  assert.equal(login.status,200);
  const signedIn=await login.json();
  assert.equal(signedIn.token,undefined);
  assert.equal(signedIn.username,'worker');
  const setCookie=login.headers.get('set-cookie')||'';
  assert.match(setCookie,/^cl_web=/);
  assert.match(setCookie,/HttpOnly/);
  assert.match(setCookie,/SameSite=Lax/);
  assert.match(setCookie,/Max-Age=28800/);
  // Loopback is plain http, so the cookie must not be marked Secure or the browser would drop it.
  assert.doesNotMatch(setCookie,/Secure/);
  const cookie=setCookie.split(';')[0];

  // Reading with the cookie works, and a write needs the header the app's own code adds: a
  // cross-site form can carry the cookie but cannot set a header.
  assert.equal((await fetch(base+'/v1/accounts',{headers:{cookie}})).status,200);
  const account=(await ledger.accounts(ownerToken)).accounts[0].name;
  const entry={id:randomUUID(),cents:1500,date:'2026-12-18',kind:'out',account,source:'بوفيه',note:'من المتصفح',images:[]};
  assert.equal((await fetch(base+'/v1/transactions',{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(entry)})).status,401);
  assert.equal((await fetch(base+'/v1/transactions',{method:'POST',headers:{cookie,'content-type':'application/json','x-cash-ledger-web':'1'},body:JSON.stringify(entry)})).status,201);
  // A cookie that arrives on a request from another origin is not a session.
  assert.equal((await fetch(base+'/v1/accounts',{headers:{cookie,origin:'https://elsewhere.example'}})).status,401);
  // The browser's session and the phone's token are both valid at the same time.
  assert.equal((await fetch(base+'/v1/accounts',{headers:{authorization:'Bearer '+ownerToken}})).status,200);

  // Signing out ends the browser's session and clears the cookie; the phone stays signed in.
  const out=await fetch(base+'/v1/auth/logout',{method:'POST',headers:{cookie,'x-cash-ledger-web':'1','x-cash-ledger-client':'web'}});
  assert.equal(out.status,200);
  assert.match(out.headers.get('set-cookie')||'',/Max-Age=0/);
  assert.equal((await fetch(base+'/v1/accounts',{headers:{cookie}})).status,401);
  assert.equal((await fetch(base+'/v1/accounts',{headers:{authorization:'Bearer '+ownerToken}})).status,200);
});

test('an owner changes a role in place and the change lands on the very next request',async()=>{
  // The member was deactivated further up; bring him back to stand in for a real account.
  await ledger.reactivateUser(ownerToken,member.id);
  const token=(await ledger.login('ahmed',RESET)).token;
  const account=(await ledger.accounts(ownerToken)).accounts[0].name;
  const entry=()=>({id:randomUUID(),cents:100,date:'2026-12-18',kind:'in',account,source,note:'',images:[]});
  await ledger.add(token,entry());

  // Demoted to viewer while signed in: no restart, no new sign-in, and the next write is refused.
  const demoted=await ledger.changeRole(ownerToken,member.id,{role:'viewer'});
  assert.deepEqual(demoted,{ok:true,user:{id:member.id,username:'ahmed',name:'أحمد',role:'viewer',active:true},changed:true});
  assert.equal((await ledger.session(token)).role,'viewer');
  await assert.rejects(ledger.add(token,entry()),{code:'ROLE_READ_ONLY'});
  // Back to member, same session, and writes work again.
  await ledger.changeRole(ownerToken,member.id,{role:'member'});
  await ledger.add(token,entry());

  // Only an owner may change a role, and the refusal comes before anything else is looked at.
  await assert.rejects(ledger.changeRole(token,member.id,{role:'owner'}),{code:'OWNER_REQUIRED'});
  // A role the server does not know, and an account that does not exist.
  await assert.rejects(ledger.changeRole(ownerToken,member.id,{role:'admin'}),{code:'INVALID_USER'});
  await assert.rejects(ledger.changeRole(ownerToken,member.id,{}),{code:'INVALID_USER'});
  await assert.rejects(ledger.changeRole(ownerToken,'nope',{role:'viewer'}),{code:'NOT_FOUND'});
  await assert.rejects(ledger.changeRole(ownerToken,'f'.repeat(24),{role:'viewer'}),{code:'NOT_FOUND'});

  // Asking for the role the account already has changes nothing and leaves no audit row behind.
  const before=+(await pool.query('SELECT count(*) FROM user_admin_events')).rows[0].count;
  assert.deepEqual(await ledger.changeRole(ownerToken,member.id,{role:'member'}),
    {ok:true,user:{id:member.id,username:'ahmed',name:'أحمد',role:'member',active:true},changed:false});
  assert.equal(+(await pool.query('SELECT count(*) FROM user_admin_events')).rows[0].count,before);

  // The last owner cannot be demoted, including by themselves.
  await assert.rejects(ledger.changeRole(ownerToken,owner.id,{role:'member'}),{code:'LAST_OWNER'});
  await assert.rejects(ledger.changeRole(ownerToken,owner.id,{role:'viewer'}),{code:'LAST_OWNER'});
  assert.equal((await ledger.users(ownerToken)).users.find(u=>u.id===owner.id).role,'owner');

  // With a second owner in place the first may step down, and the trail keeps both sides.
  const second=(await ledger.createUser(ownerToken,{username:'second',name:'مالك تاني',password:'Fifth fixture amber valley',role:'owner'})).user;
  const stepped=await ledger.changeRole(ownerToken,owner.id,{role:'member'});
  assert.equal(stepped.changed,true);assert.equal(stepped.user.role,'member');
  const audit=(await pool.query("SELECT action,actor_label,target_label,detail_json FROM user_admin_events WHERE action='change_role' ORDER BY id DESC LIMIT 1")).rows[0];
  assert.equal(audit.actor_label,'عمر');assert.equal(audit.target_label,'عمر');
  assert.deepEqual(audit.detail_json,{role_before:'owner',role_after:'member'});
  // The stepped-down owner loses the management routes at once; the remaining owner has them.
  await assert.rejects(ledger.users(ownerToken),{code:'OWNER_REQUIRED'});
  const secondToken=(await ledger.login('second','Fifth fixture amber valley')).token;
  const listed=(await ledger.users(secondToken)).users.map(u=>u.username);
  assert.ok(listed.includes('second')&&listed.includes('omar')&&listed.includes('ahmed'),listed.join(','));
  // ...and the new last owner is protected in the same way.
  await assert.rejects(ledger.changeRole(secondToken,second.id,{role:'viewer'}),{code:'LAST_OWNER'});
  // Put the fixtures back the way the rest of the suite expects them.
  await ledger.changeRole(secondToken,owner.id,{role:'owner'});
  assert.equal((await ledger.session(ownerToken)).role,'owner');
});

test('money in carries photos and a PDF exactly like money out',async()=>{
  const account=(await ledger.createAccount(ownerToken,{name:'حساب وارد بصور',opening:'0.00'})).account.name;
  const photo=jpeg.toString('base64');
  // Recorded with a photo in the same request that creates it.
  const entry={id:randomUUID(),cents:7500,date:'2026-12-18',kind:'in',account,source,note:'تحصيل',images:[photo]};
  assert.deepEqual(await ledger.add(ownerToken,entry),{ok:true});
  assert.equal((await ledger.transactions(ownerToken)).rows.find(r=>r.id===entry.id).receipts,1);
  assert.deepEqual(await ledger.receipt(ownerToken,entry.id,0),jpeg);
  // A second photo after the fact, then a PDF beside it.
  assert.deepEqual(await ledger.addReceipt(ownerToken,entry.id,{images:[photo]}),{ok:true,id:entry.id,receipts:2});
  const pdf=readFileSync(new URL('./fixtures/sample.pdf',import.meta.url));
  await ledger.attachDocument(ownerToken,entry.id,{name:'وارد.pdf',data:pdf.toString('base64')});
  const row=(await ledger.transactions(ownerToken)).rows.find(r=>r.id===entry.id);
  assert.equal(row.receipts,2);
  assert.equal(row.document.name,'وارد.pdf');
  assert.ok((await ledger.documentPage(ownerToken,entry.id,1)).length>100);
  // The balance counts it as money in, and the entry keeps its documents.
  assert.equal((await ledger.accounts(ownerToken)).accounts.find(a=>a.name===account).balance,7500);
  // The same limits as money out: no more than four photos, and only real images.
  await assert.rejects(ledger.addReceipt(ownerToken,entry.id,{images:Array(3).fill(photo)}),{code:'TOO_MANY_RECEIPTS'});
  await assert.rejects(ledger.addReceipt(ownerToken,entry.id,{images:['bm90IGFuIGltYWdl']}),{code:'INVALID_IMAGE'});
  // A viewer still cannot attach anything to it.
  const viewerToken=(await ledger.login('reader','Fourth fixture copper meadow')).token;
  await assert.rejects(ledger.addReceipt(viewerToken,entry.id,{images:[photo]}),{code:'ROLE_READ_ONLY'});
});
