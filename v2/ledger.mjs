import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../src/state.mjs';
import { MAX_CENTS, MAX_DOCUMENT, MAX_IMAGE, cents } from '../src/ledger-primitives.mjs';
import { accountRows, authLock, digest, safeInteger, totalOf, tx, writeLock } from './db.mjs';
import { cairoDay, decodeDocument, decodeImages, documentName, isJpeg, txId, validateAdd, validateFields } from './format.mjs';
import { postDue } from './recurring.mjs';
import { renderDocument } from './document.mjs';
import { normalizeUsername, hashPassword, verifyPassword } from './password.mjs';

const HEX = /^[0-9a-f]{64}$/;
// The label a reconciled gap carries. It belongs to the server, not to the owner's lists, so a
// fresh install still starts with no sources at all; the entry it writes is otherwise an ordinary
// entry that can be edited, voided, deleted and exported like any other.
export const RECONCILE_LABEL = 'فرق تسوية';
const same = (a,b) => typeof a==='string'&&typeof b==='string'&&HEX.test(a)&&HEX.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const fail = (status,code) => new ApiError(status,code);
// A name the person typed for an account or for one of the option lists.
function label(v,max=100) {
  const text=typeof v==='string'?v.trim():'';
  if(!text||[...text].length>max||/[\u0000-\u001f\u007f]/.test(text))return null;
  return text;
}
function tokenParts(v) {
  if(typeof v!=='string'||v.length>89)return [];
  const [u,s,extra]=v.split('.');return extra===undefined&&/^[a-z0-9]{1,24}$/.test(u||'')&&HEX.test(s||'')?[u,s]:[];
}
const windowMs=900_000, sessionMs=28_800_000;
// One row per sign-in, so the phone and a browser hold their own session at the same time. The
// token keeps its shape (`user.secret`) and is matched against every live row that person has.
const tokenFor = async (db,user,now) => {
  const secret=randomBytes(32).toString('hex'), until=new Date(now+sessionMs);
  // Expired rows are worthless; clearing them here keeps the table from growing without a sweep.
  await db.query('DELETE FROM sessions WHERE expires_at<=$1',[new Date(now)]);
  await db.query('INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,$4)',
    ['s-'+randomBytes(12).toString('hex'),user.id,digest(secret),until]);
  return {ok:true,token:`${user.id}.${secret}`,name:user.display_name,username:user.username,role:user.role,expiresAt:until.toISOString()};
};

export class PgLedger {
  constructor({pool,receipts,writes=true,clock=Date.now}) {Object.assign(this,{pool,receipts,writes,clock});}
  async ready() {await this.pool.query('SELECT 1 FROM schema_migrations LIMIT 1');}
  async login(raw,password) {
    const username=normalizeUsername(raw);
    const attempt=await tx(this.pool,async db=>{
      await authLock(db);
      const now=this.clock();
      const u=username?(await db.query('SELECT * FROM users WHERE username=$1',[username])).rows[0]:null;
      // Known usernames get a durable counter. Invalid names share one bounded bucket; no usernames are logged.
      const bucket='username:'+(u?.username??'_unknown');
      const prev=(await db.query('SELECT attempts,until_at FROM login_counters WHERE bucket=$1',[bucket])).rows[0];
      const count=prev&&+prev.until_at>now?prev:{attempts:0,until_at:new Date(now+windowMs)};
      if(count.attempts>=5){const e=fail(429,'RATE_LIMITED');e.retryAfter=Math.ceil((+count.until_at-now)/1000);throw e;}
      await db.query(`INSERT INTO login_counters(bucket,attempts,until_at) VALUES($1,$2,$3)
        ON CONFLICT(bucket) DO UPDATE SET attempts=excluded.attempts,until_at=excluded.until_at`,[bucket,count.attempts+1,count.until_at]);
      return {u,bucket};
    });
    const {u,bucket}=attempt;
    if(!(await verifyPassword(password,u?.active?u.password_hash:null))||!u?.active)throw fail(401,'INVALID_LOGIN');
    return tx(this.pool,async db=>{
      await authLock(db);
      const current=(await db.query('SELECT * FROM users WHERE id=$1 AND active',[u.id])).rows[0];
      if(!current||current.password_hash!==u.password_hash)throw fail(401,'INVALID_LOGIN');
      await db.query('DELETE FROM login_counters WHERE bucket=$1',[bucket]);
      return tokenFor(db,current,this.clock());
    });
  }
  async #owner(db,v) {
    const actor=await this.#auth(db,v);
    if(actor.role!=='owner')throw fail(403,'OWNER_REQUIRED');
    return actor;
  }
  async #create(db,username,name,hash,role) {
    const id=randomBytes(12).toString('hex');
    const result=await db.query(`INSERT INTO users(id,username,display_name,password_hash,role,active,display_order)
      SELECT $1,$2,$3,$4,$5,true,COALESCE(max(display_order),0)+1 FROM users ON CONFLICT(username) DO NOTHING
      RETURNING id,username,display_name AS name,role,active`,[id,username,name,hash,role]);
    if(!result.rowCount)throw fail(409,'USERNAME_IN_USE');
    return result.rows[0];
  }
  // `detail` carries both sides of a change, the way an entry's edit does, so the trail says what a
  // role was before and after and not only that somebody touched it.
  async #audit(db,action,actor,target,detail) {
    await db.query('INSERT INTO user_admin_events(action,actor_id,target_id,actor_label,target_label,detail_json,happened_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [action,actor?.id??null,target?.id??null,actor?.label??null,target?.label??null,JSON.stringify(detail??{}),new Date(this.clock())]);
  }
  #input(x,roleDefault='member') {
    const username=normalizeUsername(x?.username), name=typeof x?.name==='string'?x.name.trim():'';
    const role=x?.role??roleDefault;
    if(!username||!name||[...name].length>80||/[\u0000-\u001f\u007f]/.test(name)||!['owner','member','viewer'].includes(role))throw fail(400,'INVALID_USER');
    return {username,name,role};
  }
  async bootstrap(x) {
    const {username,name}=this.#input({...x,role:'owner'});
    const check=async db=>{if((await db.query("SELECT 1 FROM users WHERE active AND role='owner' AND username IS NOT NULL LIMIT 1")).rowCount)throw fail(409,'OWNER_ALREADY_EXISTS');};
    await check(this.pool);
    const hash=await hashPassword(x.password,username);
    return tx(this.pool,async db=>{
      await authLock(db);await check(db);
      const user=await this.#create(db,username,name,hash,'owner');
      await this.#audit(db,'bootstrap',{id:user.id,label:user.name},{id:user.id,label:user.name});
      return user;
    });
  }
  // A new deployment has no owner to sign in as. The app asks this before it shows a sign-in
  // form, so the first person to arrive creates the owner instead of looking for one.
  async bootstrapStatus() {
    const row=await this.pool.query("SELECT 1 FROM users WHERE active AND role='owner' AND username IS NOT NULL LIMIT 1");
    return {ok:true,needsOwner:row.rowCount===0};
  }
  // Creates that owner from the app and signs them in in the same step. The same guard as the
  // console command refuses it the moment an active owner exists.
  async firstOwner(x) {
    const user=await this.bootstrap(x);
    return tx(this.pool,async db=>tokenFor(db,{id:user.id,username:user.username,display_name:user.name,role:user.role},this.clock()));
  }
  async users(v) {    await this.#owner(this.pool,v);
    return {users:(await this.pool.query('SELECT id,username,display_name AS name,role,active FROM users WHERE username IS NOT NULL ORDER BY display_order')).rows};
  }
  async createUser(v,x) {
    await this.#owner(this.pool,v);
    const {username,name,role}=this.#input(x), hash=await hashPassword(x.password,username);
    return tx(this.pool,async db=>{
      await authLock(db);const actor=await this.#owner(db,v);
      const user=await this.#create(db,username,name,hash,role);
      await this.#audit(db,'create',{id:actor.id,label:actor.display_name},{id:user.id,label:user.name});
      return {ok:true,user};
    });
  }
  async #other(db,id,actor) {
    if(typeof id!=='string'||!(/^[0-9a-f]{24}$/.test(id)))throw fail(404,'NOT_FOUND');
    if(id===actor.id)throw fail(409,'CANNOT_MANAGE_SELF');
    const user=(await db.query('SELECT id,username,display_name,active FROM users WHERE id=$1 AND username IS NOT NULL',[id])).rows[0];
    if(!user)throw fail(404,'NOT_FOUND');
    return user;
  }
  async deactivateUser(v,id) {
    return tx(this.pool,async db=>{
      await authLock(db);const actor=await this.#owner(db,v);const user=await this.#other(db,id,actor);
      if(user.active){
        await db.query('UPDATE users SET active=false WHERE id=$1',[id]);
        await db.query('DELETE FROM sessions WHERE user_id=$1',[id]);
        await this.#audit(db,'deactivate',{id:actor.id,label:actor.display_name},{id:user.id,label:user.display_name});
      }
      return {ok:true};
    });
  }
  async reactivateUser(v,id) {
    return tx(this.pool,async db=>{
      await authLock(db);const actor=await this.#owner(db,v);const user=await this.#other(db,id,actor);
      if(!user.active){
        await db.query('UPDATE users SET active=true WHERE id=$1',[id]);
        await this.#audit(db,'reactivate',{id:actor.id,label:actor.display_name},{id:user.id,label:user.display_name});
      }
      return {ok:true,user:{id:user.id,username:user.username,name:user.display_name,active:true}};
    });
  }
  // A role belongs to the account, not to the sign-in. Every request reads it from the users row,
  // so the new role is what the person's very next action is judged by: a demoted member's write
  // is refused at once, with no restart and no need to sign them out.
  async changeRole(v,id,x) {
    const role=x?.role;
    if(!['owner','member','viewer'].includes(role))throw fail(400,'INVALID_USER');
    return tx(this.pool,async db=>{
      await authLock(db);const actor=await this.#owner(db,v);
      if(typeof id!=='string'||!(/^[0-9a-f]{24}$/.test(id)))throw fail(404,'NOT_FOUND');
      const user=(await db.query('SELECT id,username,display_name,role,active FROM users WHERE id=$1 AND username IS NOT NULL',[id])).rows[0];
      if(!user)throw fail(404,'NOT_FOUND');
      const same={id:user.id,username:user.username,name:user.display_name,role,active:user.active};
      if(user.role===role)return {ok:true,user:same,changed:false};
      // The ledger must always keep someone who can manage it. The last owner cannot be demoted,
      // whether that owner is another person or the one asking, and the app says why.
      if(user.active&&user.role==='owner'){
        const owners=(await db.query("SELECT count(*)::int AS n FROM users WHERE active AND role='owner' AND username IS NOT NULL")).rows[0].n;
        if(owners<=1)throw fail(409,'LAST_OWNER');
      }
      await db.query('UPDATE users SET role=$1 WHERE id=$2',[role,id]);
      await this.#audit(db,'change_role',{id:actor.id,label:actor.display_name},{id:user.id,label:user.display_name},{role_before:user.role,role_after:role});
      return {ok:true,user:same,changed:true};
    });
  }
  async deleteUser(v,id) {
    return tx(this.pool,async db=>{
      await authLock(db);const actor=await this.#owner(db,v);const user=await this.#other(db,id,actor);
      // Ledger history is never deleted with an account. Any trace of it refuses the delete.
      const held=(await db.query(`SELECT
        (SELECT count(*) FROM transactions WHERE recorded_user_id=$1 OR voided_user_id=$1) AS tx,
        (SELECT count(*) FROM account_opening_events WHERE actor_id=$1) AS openings,
        (SELECT count(*) FROM source_admin_events WHERE actor_id=$1) AS sources`,[id])).rows[0];
      if(+held.tx>0||+held.openings>0||+held.sources>0)throw fail(409,'USER_HAS_DATA');
      await db.query('DELETE FROM login_counters WHERE bucket=$1',['username:'+user.username]);
      await this.#audit(db,'delete',{id:actor.id,label:actor.display_name},{id:null,label:user.display_name+' ('+user.username+')'});
      await db.query('DELETE FROM users WHERE id=$1',[id]);
      return {ok:true};
    });
  }
  async resetUser(v,id,x) {
    const actor=await this.#owner(this.pool,v), target=await this.#other(this.pool,id,actor);
    if(!target.active)throw fail(409,'USER_INACTIVE');
    const hash=await hashPassword(x?.password,target.username);
    return tx(this.pool,async db=>{
      await authLock(db);const admin=await this.#owner(db,v), user=await this.#other(db,id,admin);
      if(!user.active)throw fail(409,'USER_INACTIVE');
      await db.query('UPDATE users SET password_hash=$1 WHERE id=$2',[hash,id]);
      await db.query('DELETE FROM sessions WHERE user_id=$1',[id]);
      await db.query('DELETE FROM login_counters WHERE bucket=$1',['username:'+user.username]);
      await this.#audit(db,'reset_password',{id:admin.id,label:admin.display_name},{id:user.id,label:user.display_name});
      return {ok:true};
    });
  }
  async #auth(db,v) {
    const [id,secret]=tokenParts(v);
    if(!id)throw fail(401,'AUTH_REQUIRED');
    const rows=(await db.query(`SELECT u.id,u.display_name,u.username,u.role,s.expires_at,s.token_hash FROM users u
      JOIN sessions s ON s.user_id=u.id WHERE u.active AND u.password_hash IS NOT NULL AND u.id=$1 AND s.expires_at>$2`,[id,new Date(this.clock())])).rows;
    const hash=digest(secret), u=rows.find(r=>same(hash,r.token_hash));
    if(!u)throw fail(401,'AUTH_REQUIRED');
    return u;
  }
  async session(v) {const u=await this.#auth(this.pool,v);return {name:u.display_name,username:u.username,role:u.role,expiresAt:u.expires_at.toISOString()};}
  async logout(v) {
    const [id,secret]=tokenParts(v);
    if(id)await this.pool.query('DELETE FROM sessions WHERE user_id=$1 AND token_hash=$2',[id,digest(secret)]);
    return {ok:true};
  }
  async accounts(v) {
    await this.session(v);
    const [accounts,lists]=await Promise.all([accountRows(this.pool),this.pool.query('SELECT name,kind FROM sources ORDER BY kind,display_order')]);
    // Two lists now: what money came in as, and what it went out for. `sources` keeps its old
    // meaning, so a phone still on 1.5.0 reads exactly what it read before.
    return {accounts,total:totalOf(accounts),
      sources:lists.rows.filter(r=>r.kind==='in').map(r=>r.name),
      outSources:lists.rows.filter(r=>r.kind==='out').map(r=>r.name)};
  }
  async transactions(v,{includeVoided=false}={}) {
    await this.session(v);
    // Voided rows stay out of the app's list unless the caller asks for the full ledger, as the export does.
    const result=await this.pool.query(`SELECT t.id,to_char(t.booking_date,'YYYY-MM-DD') AS date,t.kind,t.amount_cents,a.name AS account,
      t.source_name,t.note,t.recorded_by,t.recorded_at,(t.voided_at IS NOT NULL) AS voided,
      t.edited_by,t.edited_at,
      (SELECT json_build_object('name',d.file_name,'pages',d.page_count,'rendered',d.rendered_pages,'size',d.byte_size)
        FROM entry_documents d WHERE d.transaction_id=t.id) AS document,
      (t.recurring_rule_id IS NOT NULL) AS recurring,
      (SELECT count(*) FROM receipts r WHERE r.transaction_id=t.id)::int AS receipts
      FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE (t.voided_at IS NULL OR $1::boolean) ORDER BY t.sequence_no`,[includeVoided]);
    return {rows:result.rows.map(t=>({id:t.id,date:t.date,kind:t.kind,cents:safeInteger(t.amount_cents),account:t.account,source:t.source_name,note:t.note,by:t.recorded_by,timestamp:t.recorded_at.toISOString(),editedBy:t.edited_by||'',editedAt:t.edited_at?t.edited_at.toISOString():null,receipts:t.receipts,document:t.document||null,voided:t.voided,recurring:t.recurring})),skipped:0};
  }
  // ---- What other people recorded, told to the owner ----
  // Newest first, with how many he has not opened yet. Only the owner asks: the notes are his.
  async notifications(v) {
    await this.#owner(this.pool,v);
    const [list,unread]=await Promise.all([
      this.pool.query(`SELECT id,action,transaction_id,actor_label,direction,amount_cents,account_name,note,
        to_char(entry_date,'YYYY-MM-DD') AS entry_date,happened_at,(read_at IS NOT NULL) AS seen
        FROM notifications ORDER BY id DESC LIMIT 100`),
      this.pool.query('SELECT count(*)::int AS unread FROM notifications WHERE read_at IS NULL'),
    ]);
    return {unread:unread.rows[0].unread,items:list.rows.map(n=>({
      id:Number(n.id),action:n.action,entryId:n.transaction_id,actor:n.actor_label,kind:n.direction,
      cents:safeInteger(n.amount_cents),account:n.account_name,note:n.note,date:n.entry_date,
      timestamp:n.happened_at.toISOString(),seen:n.seen}))};
  }
  // Opening the list marks what he was shown: everything, or the ids he actually saw.
  async readNotifications(v,x) {
    await this.#owner(this.pool,v);
    const ids=Array.isArray(x?.ids)?x.ids.map(Number).filter(n=>Number.isSafeInteger(n)&&n>0).slice(0,200):[];
    const now=new Date(this.clock());
    if(ids.length)await this.pool.query('UPDATE notifications SET read_at=$2 WHERE read_at IS NULL AND id=ANY($1::bigint[])',[ids,now]);
    else await this.pool.query('UPDATE notifications SET read_at=$1 WHERE read_at IS NULL',[now]);
    const left=await this.pool.query('SELECT count(*)::int AS unread FROM notifications WHERE read_at IS NULL');
    return {ok:true,unread:left.rows[0].unread};
  }
  async #write(v,op,{ownerOnly=false,code='ROLE_CANNOT_VOID'}={}) {
    return tx(this.pool,async db=>{
      await writeLock(db);
      const u=await this.#auth(db,v);
      if(!this.writes)throw fail(503,'WRITES_DISABLED');
      // Roles are enforced here, on the server, whatever the app shows.
      if(u.role==='viewer')throw fail(403,'ROLE_READ_ONLY');
      if(ownerOnly&&u.role!=='owner')throw fail(403,code);
      return op(db,u);
    });
  }
  async add(v,x) {
    return this.#write(v,async(db,u)=>{
      const blobs=validateAdd(x,this.clock());
      const prior=(await db.query('SELECT recorded_user_id,voided_at FROM transactions WHERE id=$1',[x.id])).rows[0];
      // Never recycle an ID after void. Same actor retries remain duplicate successes and cannot resurrect it.
      if(prior){if(prior.recorded_user_id!==u.id)throw fail(409,'ID_IN_USE');return {ok:true,duplicate:true};}
      const a=(await db.query('SELECT id,name FROM accounts WHERE name=$1',[typeof x.account==='string'?x.account:null])).rows[0];
      const source=typeof x.source==='string'?x.source.trim():'';
      // Money in must name a source the owner keeps in that list. Money out may name a reason, but
      // a reason is a label on the entry: one he has since removed from the list still records.
      const listed=x.kind!=='in'||Boolean(source&&(await db.query('SELECT 1 FROM sources WHERE name=$1 AND kind=$2',[source,x.kind])).rowCount);
      if(!a||!listed)throw fail(400,'INVALID_ACCOUNT_OR_SOURCE');
      await db.query(`INSERT INTO transactions(id,booking_date,kind,amount_cents,account_id,source_name,note,recorded_by,recorded_user_id,recorded_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[x.id,x.date,x.kind,x.cents,a.id,source,x.note.trim(),u.display_name,u.id,new Date(this.clock())]);
      for(const [i,bytes] of blobs.entries()){
        const storage=await this.receipts.put(bytes);
        await db.query('INSERT INTO receipts(transaction_id,position,storage_id,byte_size,sha256) VALUES($1,$2,$3,$4,$5)',[x.id,i,storage,bytes.length,digest(bytes)]);
      }
      // Somebody other than the owner recorded it, so the owner hears about it. The entry is
      // already the ledger's; this only tells him who wrote it and what it was.
      await this.#noteOwner(db,u,'add',{id:x.id,date:x.date,kind:x.kind,cents:x.cents,account:a.name,note:x.note.trim()});
      return {ok:true};
    });
  }
  // ---- Editing a recorded entry, and its document afterwards ----
  // One entry as it stands now, locked for the change. A voided entry is not part of the ledger
  // any more, so it is refused rather than quietly rewritten behind a balance nobody counts.
  async #entryForEdit(db,id) {
    const row=(await db.query(`SELECT t.id,to_char(t.booking_date,'YYYY-MM-DD') AS date,t.kind,t.amount_cents,
      a.name AS account,t.source_name,t.note,t.voided_at
      FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE t.id=$1 FOR UPDATE OF t`,[id])).rows[0];
    if(!row)throw fail(404,'NOT_FOUND');
    if(row.voided_at)throw fail(409,'ENTRY_VOIDED');
    return row;
  }
  #snapshot(row) {
    return {date:row.date,kind:row.kind,cents:safeInteger(row.amount_cents),account:row.account,source:row.source_name,note:row.note};
  }
  // What changed, by whom, and when. The row keeps both sides of the change, so a later edit or
  // a delete cannot rewrite what an earlier one says.
  async #recordEdit(db,id,action,u,before,after) {
    const now=new Date(this.clock());
    await db.query('INSERT INTO transaction_edits(transaction_id,action,actor_id,actor_label,before_json,after_json,happened_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id,action,u.id,u.display_name,JSON.stringify(before),JSON.stringify(after),now]);
    await db.query('UPDATE transactions SET edited_by=$2,edited_user_id=$3,edited_at=$4 WHERE id=$1',[id,u.display_name,u.id,now]);
  }
  // A person other than the owner recorded or changed an entry. The owner gets one note per
  // entry: who did it, what it was, and the account it touched. A viewer never writes, so only a
  // member reaches this, and the owner's own work is not news to him.
  async #noteOwner(db,u,action,entry) {
    if(u.role==='owner')return;
    await db.query(`INSERT INTO notifications(action,transaction_id,actor_id,actor_label,direction,amount_cents,account_name,note,entry_date,happened_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [action,entry.id,u.id,u.display_name,entry.kind,entry.cents,entry.account,entry.note,entry.date,new Date(this.clock())]);
  }
  // A recorded entry stays editable: the amount, the date, the account, the reason or the note.
  // Owner and member alike, whatever the app shows, and never a viewer.
  async editEntry(v,id,x) {
    if(!txId(id))throw fail(400,'INVALID_TRANSACTION_ID');
    return this.#write(v,async(db,u)=>{
      const row=await this.#entryForEdit(db,id);
      const before=this.#snapshot(row);
      // Only what was sent changes; everything else stays exactly as it was recorded.
      const sent={};
      for(const key of ['date','kind','cents','account','source','note'])if(x&&x[key]!==undefined)sent[key]=x[key];
      const merged={...before,...sent};
      const kindChanged=merged.kind!==before.kind;
      const fields=validateFields(merged,this.clock(),{
        inSource:kindChanged||sent.source!==undefined,
        outReason:kindChanged||sent.source!==undefined||sent.note!==undefined,
      });
      const accountName=typeof sent.account==='string'?sent.account.trim():before.account;
      const account=(await db.query('SELECT id,name FROM accounts WHERE name=$1',[accountName])).rows[0];
      if(!account)throw fail(400,'ACCOUNT_UNKNOWN');
      // The same list rules as a new entry: money in names a source the owner keeps, money out
      // may name a reason that has since left the list. A reconciliation's own label is the
      // server's, so it is never asked of the list: the entry it wrote stays editable.
      if(fields.kind==='in'&&fields.source!==RECONCILE_LABEL&&!(await db.query('SELECT 1 FROM sources WHERE name=$1 AND kind=$2',[fields.source,'in'])).rowCount)throw fail(400,'INVALID_ACCOUNT_OR_SOURCE');
      // Money in carries no document: neither photos nor a PDF. Both have to be removed before the
      // kind changes, and the app says exactly that.
      if(fields.kind==='in'&&(await db.query('SELECT 1 FROM receipts WHERE transaction_id=$1 LIMIT 1',[id])).rowCount)throw fail(409,'ENTRY_HAS_RECEIPTS');
      if(fields.kind==='in'&&(await db.query('SELECT 1 FROM entry_documents WHERE transaction_id=$1 LIMIT 1',[id])).rowCount)throw fail(409,'ENTRY_HAS_RECEIPTS');
      await db.query('UPDATE transactions SET booking_date=$2,kind=$3,amount_cents=$4,account_id=$5,source_name=$6,note=$7 WHERE id=$1',
        [id,fields.date,fields.kind,fields.cents,account.id,fields.source,fields.note]);
      const after={...fields,account:account.name};
      const changed=Object.keys(after).filter(key=>after[key]!==before[key]);
      // Saving an untouched form is not an edit, and does not put a row in the history.
      if(changed.length){
        const pick=source=>Object.fromEntries(changed.map(key=>[key,source[key]]));
        await this.#recordEdit(db,id,'edit',u,pick(before),pick(after));
        await this.#noteOwner(db,u,'edit',{id,date:fields.date,kind:fields.kind,cents:fields.cents,account:account.name,note:fields.note});
      }
      return {ok:true,id,changed:changed.length>0};
    });
  }
  // A document added to an entry after the fact: one to four photos, appended in order.
  async addReceipt(v,id,x) {
    if(!txId(id))throw fail(400,'INVALID_TRANSACTION_ID');
    if(!Array.isArray(x?.images)||!x.images.length||x.images.length>4)throw fail(400,'INVALID_IMAGE');
    const blobs=decodeImages(x.images);
    return this.#write(v,async(db,u)=>{
      const row=await this.#entryForEdit(db,id);
      // The document belongs to money out, the same as when the entry is recorded.
      if(row.kind!=='out')throw fail(409,'ENTRY_TAKES_NO_RECEIPTS');
      const existing=(await db.query('SELECT position FROM receipts WHERE transaction_id=$1 ORDER BY position',[id])).rows;
      if(existing.length+blobs.length>4)throw fail(409,'TOO_MANY_RECEIPTS');
      for(const [i,bytes] of blobs.entries()){
        const storage=await this.receipts.put(bytes);
        await db.query('INSERT INTO receipts(transaction_id,position,storage_id,byte_size,sha256) VALUES($1,$2,$3,$4,$5)',
          [id,existing.length+i,storage,bytes.length,digest(bytes)]);
      }
      const total=existing.length+blobs.length;
      await this.#recordEdit(db,id,'receipt_add',u,{receipts:existing.length},{receipts:total});
      return {ok:true,id,receipts:total};
    });
  }
  // A document taken off an entry. The photos stay in their order, 0..count-1, because that is
  // how the app asks for one: the positions close up behind the removed photo.
  async removeReceipt(v,id,position) {
    if(!txId(id))throw fail(400,'INVALID_TRANSACTION_ID');
    const index=Number(position);
    if(!Number.isInteger(index)||index<0||index>3)throw fail(404,'NOT_FOUND');
    const result=await tx(this.pool,async db=>{
      await writeLock(db);
      const u=await this.#auth(db,v);
      if(!this.writes)throw fail(503,'WRITES_DISABLED');
      if(u.role==='viewer')throw fail(403,'ROLE_READ_ONLY');
      await this.#entryForEdit(db,id);
      const all=(await db.query('SELECT position,storage_id,byte_size,sha256 FROM receipts WHERE transaction_id=$1 ORDER BY position',[id])).rows;
      const gone=all.find(r=>r.position===index);
      if(!gone)throw fail(404,'NOT_FOUND');
      const keep=all.filter(r=>r.position!==index);
      await db.query('DELETE FROM receipts WHERE transaction_id=$1',[id]);
      for(const [i,r] of keep.entries())
        await db.query('INSERT INTO receipts(transaction_id,position,storage_id,byte_size,sha256) VALUES($1,$2,$3,$4,$5)',[id,i,r.storage_id,r.byte_size,r.sha256]);
      await this.#recordEdit(db,id,'receipt_remove',u,{receipts:all.length},{receipts:keep.length});
      return {storage:gone.storage_id,count:keep.length};
    });
    // The file goes after the commit, like a deleted entry's: a leftover file is harmless.
    await this.receipts.remove(result.storage).catch(()=>{});
    return {ok:true,id,receipts:result.count};
  }
  // ---- A PDF document on an entry, beside its photos ----
  // The file is rendered before anything is written, so a broken PDF never reaches the ledger and
  // the pages the phone will read are ready the moment the attach succeeds.
  async attachDocument(v,id,x) {
    if(!txId(id))throw fail(400,'INVALID_TRANSACTION_ID');
    const bytes=decodeDocument(x?.data);
    const name=documentName(x?.name)||'document.pdf';
    let rendered;
    try { rendered=renderDocument(bytes); } catch { throw fail(400,'INVALID_DOCUMENT'); }
    if(!rendered.pageCount||!rendered.pages.length)throw fail(400,'INVALID_DOCUMENT');
    const written=[];
    let replaced=[];
    try {
      replaced=await this.#write(v,async(db,u)=>{
        const row=await this.#entryForEdit(db,id);
        // The document belongs to money out, the same as its photos.
        if(row.kind!=='out')throw fail(409,'ENTRY_TAKES_NO_RECEIPTS');
        const prior=(await db.query('SELECT storage_id,file_name FROM entry_documents WHERE transaction_id=$1',[id])).rows[0];
        const oldPages=(await db.query('SELECT storage_id FROM document_pages WHERE transaction_id=$1',[id])).rows.map(r=>r.storage_id);
        const pdf=await this.receipts.put(bytes,'pdf');
        written.push(['pdf',pdf]);
        // The document row first: its pages point at it.
        await db.query(`INSERT INTO entry_documents(transaction_id,storage_id,byte_size,sha256,file_name,page_count,rendered_pages,uploaded_by,uploaded_user_id,uploaded_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
          ON CONFLICT(transaction_id) DO UPDATE SET storage_id=excluded.storage_id,byte_size=excluded.byte_size,sha256=excluded.sha256,
            file_name=excluded.file_name,page_count=excluded.page_count,rendered_pages=excluded.rendered_pages,
            uploaded_by=excluded.uploaded_by,uploaded_user_id=excluded.uploaded_user_id,uploaded_at=excluded.uploaded_at`,
          [id,pdf,bytes.length,digest(bytes),name,rendered.pageCount,rendered.pages.length,u.display_name,u.id,new Date(this.clock())]);
        await db.query('DELETE FROM document_pages WHERE transaction_id=$1',[id]);
        for(const [i,page] of rendered.pages.entries()){
          const image=await this.receipts.put(page,'jpg');
          written.push(['jpg',image]);
          await db.query('INSERT INTO document_pages(transaction_id,page,storage_id,byte_size,sha256) VALUES($1,$2,$3,$4,$5)',
            [id,i+1,image,page.length,digest(page)]);
        }
        await this.#recordEdit(db,id,prior?'document_replace':'document_attach',u,
          {document:prior?prior.file_name:null},
          {document:name,pages:rendered.pageCount,bytes:bytes.length});
        return [...(prior?[['pdf',prior.storage_id]]:[]),...oldPages.map(s=>['jpg',s])];
      });
    } catch(e){
      // Nothing was committed: the files this attempt wrote are leftovers, not ledger content.
      for(const [ext,file] of written) await this.receipts.remove(file,ext).catch(()=>{});
      throw e;
    }
    // The replaced file goes after the commit, like a deleted entry's photos.
    for(const [ext,file] of replaced) await this.receipts.remove(file,ext).catch(()=>{});
    return {ok:true,id,name,pages:rendered.pageCount,rendered:rendered.pages.length,bytes:bytes.length};
  }
  // The original file, exactly as it was attached: what a share or a print should hand over.
  async document(v,id) {
    await this.session(v);
    if(!txId(id))throw fail(404,'NOT_FOUND');
    const row=(await this.pool.query(`SELECT d.storage_id,d.byte_size,d.sha256,d.file_name FROM entry_documents d
      JOIN transactions t ON t.id=d.transaction_id WHERE t.voided_at IS NULL AND d.transaction_id=$1`,[id])).rows[0];
    if(!row)throw fail(404,'NOT_FOUND');
    const bytes=await this.receipts.read(row.storage_id,'pdf',MAX_DOCUMENT);
    if(bytes.length!==row.byte_size||digest(bytes)!==row.sha256)throw fail(503,'RECEIPT_STORAGE_ERROR');
    return {bytes,name:row.file_name||'document.pdf'};
  }
  // One rendered page, read the way a receipt photo is read.
  async documentPage(v,id,page) {
    await this.session(v);
    if(!txId(id)||!Number.isInteger(page)||page<1||page>200)throw fail(404,'NOT_FOUND');
    const row=(await this.pool.query(`SELECT p.storage_id,p.byte_size,p.sha256 FROM document_pages p
      JOIN transactions t ON t.id=p.transaction_id WHERE t.voided_at IS NULL AND p.transaction_id=$1 AND p.page=$2`,[id,page])).rows[0];
    if(!row)throw fail(404,'NOT_FOUND');
    const bytes=await this.receipts.read(row.storage_id,'jpg',MAX_IMAGE);
    if(!isJpeg(bytes)||bytes.length!==row.byte_size||digest(bytes)!==row.sha256)throw fail(503,'RECEIPT_STORAGE_ERROR');
    return bytes;
  }
  async removeDocument(v,id) {
    if(!txId(id))throw fail(400,'INVALID_TRANSACTION_ID');
    const files=await tx(this.pool,async db=>{
      await writeLock(db);
      const u=await this.#auth(db,v);
      if(!this.writes)throw fail(503,'WRITES_DISABLED');
      if(u.role==='viewer')throw fail(403,'ROLE_READ_ONLY');
      await this.#entryForEdit(db,id);
      const row=(await db.query('SELECT storage_id,file_name FROM entry_documents WHERE transaction_id=$1',[id])).rows[0];
      if(!row)throw fail(404,'NOT_FOUND');
      const pages=(await db.query('SELECT storage_id FROM document_pages WHERE transaction_id=$1',[id])).rows.map(r=>r.storage_id);
      await db.query('DELETE FROM document_pages WHERE transaction_id=$1',[id]);
      await db.query('DELETE FROM entry_documents WHERE transaction_id=$1',[id]);
      await this.#recordEdit(db,id,'document_remove',u,{document:row.file_name},{document:null});
      return [['pdf',row.storage_id],...pages.map(s=>['jpg',s])];
    });
    for(const [ext,file] of files) await this.receipts.remove(file,ext).catch(()=>{});
    return {ok:true,id};
  }
  async setOpening(v,x) {
    return this.#write(v,async (db,u)=>{
      const name=typeof x?.account==='string'?x.account.trim():'';
      if(!name)throw fail(400,'ACCOUNT_UNKNOWN');
      const amount=x?.amount;
      const n=typeof amount==='number'?amount:typeof amount==='string'&&amount.trim()?Number(amount.replace(/,/g,'')):NaN;
      const value=cents(n);
      if(value===null||n<0)throw fail(400,'AMOUNT_INVALID');
      const before=(await db.query('SELECT id,opening_cents FROM accounts WHERE name=$1',[name])).rows[0];
      if(!before)throw fail(400,'ACCOUNT_UNKNOWN');
      await db.query('UPDATE accounts SET opening_cents=$1 WHERE id=$2',[value,before.id]);
      await db.query('INSERT INTO account_opening_events(account_id,previous_cents,new_cents,actor_id,happened_at) VALUES($1,$2,$3,$4,$5)',[before.id,before.opening_cents,value,u.id,new Date(this.clock())]);
      return {ok:true,account:name,opening:value/100};
    });
  }
  // ---- Reconciling an account to the balance the person can see ----
  // The gap is never folded into the balance and never hidden: it is one ordinary entry, dated the
  // day it is recorded, so the statement shows it beside everything else and a second gap shows up
  // as a second entry. Owner and member alike, never a viewer.
  async reconcile(v,name,x) {
    const raw=x?.amount;
    const n=typeof raw==='number'?raw:typeof raw==='string'&&raw.trim()?Number(raw.replace(/,/g,'')):NaN;
    const target=cents(n);
    if(target===null)throw fail(400,'AMOUNT_INVALID');
    const note=typeof x?.note==='string'?x.note.trim():'';
    if([...note].length>500||/[\u0000-\u001f\u007f]/.test(note))throw fail(400,'INVALID_TRANSACTION');
    return this.#write(v,async(db,u)=>{
      const accountName=typeof name==='string'?name.trim():'';
      const account=(await db.query('SELECT id,name,opening_cents FROM accounts WHERE name=$1 FOR UPDATE',[accountName])).rows[0];
      if(!account)throw fail(400,'ACCOUNT_UNKNOWN');
      // Without an opening balance there is no balance to compare the real one with. The app says
      // so and points at the opening-balance screen, rather than guessing a baseline.
      if(account.opening_cents===null)throw fail(409,'RECONCILE_NO_OPENING');
      const net=(await db.query(`SELECT COALESCE(sum(CASE WHEN kind='in' THEN amount_cents ELSE -amount_cents END),0) AS change
        FROM transactions WHERE account_id=$1 AND voided_at IS NULL`,[account.id])).rows[0];
      const balance=safeInteger(BigInt(account.opening_cents)+BigInt(net.change));
      const difference=target-balance;
      // A balance that already matches writes nothing at all: there is no gap to record.
      if(difference===0)return {ok:true,changed:false,duplicate:false,balance,difference:0,entry:null};
      // The same id twice is one reconciliation, so a double tap cannot write the gap twice.
      if(txId(x?.id)){
        const prior=(await db.query('SELECT recorded_user_id FROM transactions WHERE id=$1',[x.id])).rows[0];
        if(prior){if(prior.recorded_user_id!==u.id)throw fail(409,'ID_IN_USE');return {ok:true,changed:false,duplicate:true,balance,difference:0,entry:null};}
      }
      const amount=Math.abs(difference);
      if(amount>MAX_CENTS)throw fail(400,'AMOUNT_INVALID');
      const kind=difference>0?'in':'out', id=txId(x?.id)?x.id:randomBytes(16).toString('hex');
      await db.query(`INSERT INTO transactions(id,booking_date,kind,amount_cents,account_id,source_name,note,recorded_by,recorded_user_id,recorded_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[id,cairoDay(this.clock()),kind,amount,account.id,RECONCILE_LABEL,note,u.display_name,u.id,new Date(this.clock())]);
      await this.#noteOwner(db,u,'add',{id,date:cairoDay(this.clock()),kind,cents:amount,account:account.name,note});
      return {ok:true,changed:true,duplicate:false,balance:target,difference,entry:{id,label:RECONCILE_LABEL,kind,cents:amount,note}};
    });
  }
  // ---- What the owner controls from Settings: accounts and the two option lists ----
  async createAccount(v,x) {
    return this.#write(v,async(db,u)=>{
      const name=label(x?.name,80);
      if(!name)throw fail(400,'ACCOUNT_NAME_INVALID');
      const raw=x?.opening;
      const n=typeof raw==='number'?raw:typeof raw==='string'&&raw.trim()?Number(raw.replace(/,/g,'')):NaN;
      const opening=cents(n);
      if(opening===null||n<0)throw fail(400,'AMOUNT_INVALID');
      const row=(await db.query(`INSERT INTO accounts(name,display_order,opening_cents)
        SELECT $1,COALESCE(max(display_order),0)+1,$2 FROM accounts
        ON CONFLICT(name) DO NOTHING RETURNING id,name`,[name,opening])).rows[0];
      if(!row)throw fail(409,'ACCOUNT_EXISTS');
      await db.query('INSERT INTO account_admin_events(action,account_name,opening_cents,actor_id,actor_label,happened_at) VALUES($1,$2,$3,$4,$5,$6)',
        ['create',name,opening,u.id,u.display_name,new Date(this.clock())]);
      return {ok:true,account:{name:row.name,opening,balance:opening,entries:0}};
    },{ownerOnly:true,code:'OWNER_ONLY'});
  }
  async deleteAccount(v,name) {
    const target=label(name,80);
    if(!target)throw fail(404,'NOT_FOUND');
    const files=await tx(this.pool,async db=>{
      await writeLock(db);
      const u=await this.#auth(db,v);
      if(!this.writes)throw fail(503,'WRITES_DISABLED');
      if(u.role==='viewer')throw fail(403,'ROLE_READ_ONLY');
      if(u.role!=='owner')throw fail(403,'OWNER_ONLY');
      const a=(await db.query('SELECT id,name,opening_cents FROM accounts WHERE name=$1',[target])).rows[0];
      if(!a)throw fail(404,'NOT_FOUND');
      // A real delete, as he asked: the account's entries go with it. The app states the count
      // before it calls this, and the audit row keeps the name after the account is gone.
      const receipts=(await db.query('SELECT r.storage_id FROM receipts r JOIN transactions t ON t.id=r.transaction_id WHERE t.account_id=$1',[a.id])).rows.map(r=>r.storage_id);
      // The entries' documents go with them, rows and files alike.
      const documents=(await db.query('SELECT d.storage_id FROM entry_documents d JOIN transactions t ON t.id=d.transaction_id WHERE t.account_id=$1',[a.id])).rows.map(r=>r.storage_id);
      const pages=(await db.query('SELECT p.storage_id FROM document_pages p JOIN transactions t ON t.id=p.transaction_id WHERE t.account_id=$1',[a.id])).rows.map(r=>r.storage_id);
      await db.query('DELETE FROM receipts WHERE transaction_id IN (SELECT id FROM transactions WHERE account_id=$1)',[a.id]);
      const entries=(await db.query('DELETE FROM transactions WHERE account_id=$1 RETURNING id',[a.id])).rowCount;
      await db.query('DELETE FROM account_opening_events WHERE account_id=$1',[a.id]);
      await db.query('DELETE FROM accounts WHERE id=$1',[a.id]);
      await db.query('INSERT INTO account_admin_events(action,account_name,opening_cents,entries_removed,actor_id,actor_label,happened_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
        ['delete',a.name,a.opening_cents,entries,u.id,u.display_name,new Date(this.clock())]);
      return [...receipts.map(s=>['jpg',s]),...documents.map(s=>['pdf',s]),...pages.map(s=>['jpg',s])];
    });
    // Files go after the commit: a leftover file is harmless, a deleted one that a backup still
    // refers to is not.
    for(const [ext,id] of files) await this.receipts.remove(id,ext).catch(()=>{});
    return {ok:true,name:target};
  }
  async createCategory(v,x) {
    const kind=x?.kind==='out'?'out':x?.kind==='in'?'in':null;
    const name=label(x?.name,100);
    if(!kind||!name)throw fail(400,'LIST_INVALID');
    return this.#write(v,async(db,u)=>{
      const row=(await db.query(`INSERT INTO sources(name,kind,display_order)
        SELECT $1,$2,COALESCE(max(display_order),0)+1 FROM sources WHERE kind=$2
        ON CONFLICT DO NOTHING RETURNING name`,[name,kind])).rows[0];
      if(!row)throw fail(409,'LIST_ITEM_EXISTS');
      await db.query('INSERT INTO source_admin_events(source_name,kind,actor_id,happened_at) VALUES($1,$2,$3,$4)',
        [name,kind,u.id,new Date(this.clock())]);
      return {ok:true,name,kind};
    },{ownerOnly:true,code:'OWNER_ONLY'});
  }
  async deleteCategory(v,kind,name) {
    const dir=kind==='out'?'out':kind==='in'?'in':null;
    const target=label(name,100);
    if(!dir||!target)throw fail(400,'LIST_INVALID');
    return this.#write(v,async db=>{
      // Entries keep the label they were recorded with; only the picker loses it.
      if(!(await db.query('DELETE FROM sources WHERE name=$1 AND kind=$2',[target,dir])).rowCount)throw fail(404,'NOT_FOUND');
      return {ok:true,name:target,kind:dir};
    },{ownerOnly:true,code:'OWNER_ONLY'});
  }
  // A real delete of one entry, receipt photos included. Voiding stays the reversible option.
  async deleteEntry(v,id) {
    if(!txId(id))throw fail(400,'INVALID_TRANSACTION_ID');
    const files=await tx(this.pool,async db=>{
      await writeLock(db);
      const u=await this.#auth(db,v);
      if(!this.writes)throw fail(503,'WRITES_DISABLED');
      if(u.role==='viewer')throw fail(403,'ROLE_READ_ONLY');
      if(u.role!=='owner')throw fail(403,'OWNER_ONLY');
      if(!(await db.query('SELECT 1 FROM transactions WHERE id=$1',[id])).rowCount)throw fail(404,'NOT_FOUND');
      const receipts=(await db.query('SELECT storage_id FROM receipts WHERE transaction_id=$1',[id])).rows.map(r=>r.storage_id);
      const documents=(await db.query('SELECT storage_id FROM entry_documents WHERE transaction_id=$1',[id])).rows.map(r=>r.storage_id);
      const pages=(await db.query('SELECT storage_id FROM document_pages WHERE transaction_id=$1',[id])).rows.map(r=>r.storage_id);
      await db.query('DELETE FROM receipts WHERE transaction_id=$1',[id]);
      // The document rows go with the entry; the files are removed after the commit.
      await db.query('DELETE FROM transactions WHERE id=$1',[id]);
      return [...receipts.map(s=>['jpg',s]),...documents.map(s=>['pdf',s]),...pages.map(s=>['jpg',s])];
    });
    for(const [ext,storage] of files) await this.receipts.remove(storage,ext).catch(()=>{});
    return {ok:true,id};
  }
  async void(v,id) {
    return this.#write(v,async(db,u)=>{
      if(!txId(id))throw fail(400,'INVALID_TRANSACTION_ID');
      if(!(await db.query(`UPDATE transactions SET voided_user_id=$2,voided_by=$3,voided_at=$4 WHERE id=$1 AND voided_at IS NULL`,[id,u.id,u.display_name,new Date(this.clock())])).rowCount)throw fail(404,'NOT_FOUND');
      return {ok:true,id};
    },{ownerOnly:true});
  }
  async receipt(v,id,index) {
    await this.session(v);
    if(!txId(id)||!Number.isInteger(index)||index<0||index>3)throw fail(404,'NOT_FOUND');
    const r=(await this.pool.query(`SELECT r.storage_id,r.byte_size,r.sha256 FROM receipts r JOIN transactions t ON t.id=r.transaction_id
      WHERE t.voided_at IS NULL AND r.transaction_id=$1 AND r.position=$2`,[id,index])).rows[0];
    if(!r)throw fail(404,'NOT_FOUND');
    const bytes=await this.receipts.read(r.storage_id);
    if(!isJpeg(bytes)||bytes.length!==r.byte_size||digest(bytes)!==r.sha256)throw fail(503,'RECEIPT_STORAGE_ERROR');
    return bytes;
  }
  // ---- Recurring entries: a rule the server posts on its day ----
  // What a rule must carry, checked the way an entry is: a real amount, a day the month can have,
  // and a source for money in. Money out may name a reason, exactly like an entry.
  #rule(x) {
    const id = typeof x?.id === 'string' ? x.id : '';
    if (!txId(id)) throw fail(400, 'INVALID_RULE');
    const kind = x?.kind === 'in' ? 'in' : x?.kind === 'out' ? 'out' : null;
    const amount = Number.isSafeInteger(x?.cents) ? x.cents : null;
    const day = Number.isInteger(x?.day) ? x.day : null;
    const note = typeof x?.note === 'string' ? x.note : '';
    const source = typeof x?.source === 'string' ? x.source.trim() : '';
    const account = typeof x?.account === 'string' ? x.account.trim() : '';
    if (!kind || amount === null || amount < 1 || amount > MAX_CENTS || day === null || day < 1 || day > 31 ||
      note.length > 500 || source.length > 100) throw fail(400, 'INVALID_RULE');
    if (kind === 'in' && !source) throw fail(400, 'INVALID_RULE');
    if (kind === 'out' && !source && !note.trim()) throw fail(400, 'INVALID_RULE');
    return { id, kind, cents: amount, day, note, source, account };
  }
  // Rules are the owner's, like the accounts and the two lists: they move money with nobody there.
  async rules(v) {
    await this.session(v);
    const rows = (await this.pool.query(`SELECT r.id,r.kind,r.amount_cents,r.account_name AS account,r.source_name AS source,r.note,
      r.day_of_month,r.active,r.paused_reason,r.missed_months,r.created_label,r.created_user_id,
      to_char(r.last_posted_period,'YYYY-MM-DD') AS last_posted,to_char(r.created_on,'YYYY-MM-DD') AS created_on,
      r.created_at,(r.account_id IS NULL) AS account_gone
      FROM recurring_rules r ORDER BY r.created_on,r.id`)).rows;
    return { rules: rows.map(r => ({
      id: r.id, kind: r.kind, cents: safeInteger(r.amount_cents), account: r.account, source: r.source, note: r.note,
      day: r.day_of_month, active: r.active, pausedReason: r.paused_reason, missed: r.missed_months,
      lastPosted: r.last_posted, createdOn: r.created_on, createdAt: r.created_at.toISOString(),
      accountGone: r.account_gone,
    })) };
  }
  async addRule(v, x) {
    const input = this.#rule(x);
    if (!input.account) throw fail(400, 'ACCOUNT_UNKNOWN');
    await this.#write(v, async (db, u) => {
      const account = (await db.query('SELECT id,name FROM accounts WHERE name=$1', [input.account])).rows[0];
      if (!account) throw fail(400, 'ACCOUNT_UNKNOWN');
      // Money in must name a source from that list, the same rule the entry form follows.
      if (input.kind === 'in' && !(await db.query('SELECT 1 FROM sources WHERE name=$1 AND kind=$2', [input.source, 'in'])).rowCount)
        throw fail(400, 'INVALID_ACCOUNT_OR_SOURCE');
      const now = this.clock();
      await db.query(`INSERT INTO recurring_rules(id,kind,amount_cents,account_id,account_name,source_name,note,day_of_month,active,created_user_id,created_label,created_on,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,true,$9,$10,$11,$12)`,
        [input.id, input.kind, input.cents, account.id, account.name, input.source, input.note, input.day,
          u.id, u.display_name, cairoDay(now), new Date(now)]);
      return input.id;
    }, { ownerOnly: true, code: 'OWNER_ONLY' });
    // A rule written on the day it is due posts now, so the app shows the entry it promised.
    await postDue(this.pool, { now: this.clock(), writes: this.writes }).catch(() => {});
    return { ok: true, id: input.id };
  }
  async setRule(v, id, x) {
    if (!txId(id)) throw fail(400, 'INVALID_RULE');
    if (typeof x?.active !== 'boolean') throw fail(400, 'INVALID_RULE');
    await this.#write(v, async db => {
      const rule = (await db.query('SELECT id,account_id FROM recurring_rules WHERE id=$1', [id])).rows[0];
      if (!rule) throw fail(404, 'NOT_FOUND');
      // A rule whose account was deleted cannot be switched back on until the account is back.
      if (x.active && rule.account_id === null) throw fail(409, 'RULE_ACCOUNT_GONE');
      await db.query('UPDATE recurring_rules SET active=$2,paused_reason=$3 WHERE id=$1', [id, x.active, x.active ? null : 'paused']);
      return true;
    }, { ownerOnly: true, code: 'OWNER_ONLY' });
    if (x.active) await postDue(this.pool, { now: this.clock(), writes: this.writes }).catch(() => {});
    return { ok: true, id, active: x.active };
  }
  async deleteRule(v, id) {
    if (!txId(id)) throw fail(400, 'INVALID_RULE');
    await this.#write(v, async db => {
      // The entries it already posted stay, marked as recurring: the rule is gone, what it recorded is not.
      if (!(await db.query('DELETE FROM recurring_rules WHERE id=$1', [id])).rowCount) throw fail(404, 'NOT_FOUND');
      return true;
    }, { ownerOnly: true, code: 'OWNER_ONLY' });
    return { ok: true, id };
  }
}
