import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../src/state.mjs';
import { cents } from '../src/ledger-primitives.mjs';
import { accountRows, authLock, digest, safeInteger, totalOf, tx, writeLock } from './db.mjs';
import { isJpeg, txId, validateAdd } from './format.mjs';
import { normalizeUsername, hashPassword, verifyPassword } from './password.mjs';

const HEX = /^[0-9a-f]{64}$/;
const same = (a,b) => typeof a==='string'&&typeof b==='string'&&HEX.test(a)&&HEX.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const fail = (status,code) => new ApiError(status,code);
function tokenParts(v) {
  if(typeof v!=='string'||v.length>89)return [];
  const [u,s,extra]=v.split('.');return extra===undefined&&/^[a-z0-9]{1,24}$/.test(u||'')&&HEX.test(s||'')?[u,s]:[];
}
const windowMs=900_000, sessionMs=28_800_000;
const tokenFor = async (db,user,now) => {
  const secret=randomBytes(32).toString('hex'), until=new Date(now+sessionMs);
  await db.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,$3)
    ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at`,[user.id,digest(secret),until]);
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
  async #audit(db,action,actor,target) {
    await db.query('INSERT INTO user_admin_events(action,actor_id,target_id,actor_label,target_label,happened_at) VALUES($1,$2,$3,$4,$5,$6)',
      [action,actor?.id??null,target?.id??null,actor?.label??null,target?.label??null,new Date(this.clock())]);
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
  async users(v) {
    await this.#owner(this.pool,v);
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
    const u=(await db.query(`SELECT u.id,u.display_name,u.username,u.role,s.expires_at,s.token_hash FROM users u
      JOIN sessions s ON s.user_id=u.id WHERE u.active AND u.password_hash IS NOT NULL AND u.id=$1 AND s.expires_at>$2`,[id,new Date(this.clock())])).rows[0];
    if(!u||!same(digest(secret),u.token_hash))throw fail(401,'AUTH_REQUIRED');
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
    const [accounts,sources]=await Promise.all([accountRows(this.pool),this.pool.query('SELECT name FROM sources ORDER BY display_order')]);
    return {accounts,total:totalOf(accounts),sources:sources.rows.map(r=>r.name)};
  }
  async transactions(v,{includeVoided=false}={}) {
    await this.session(v);
    // Voided rows stay out of the app's list unless the caller asks for the full ledger, as the export does.
    const result=await this.pool.query(`SELECT t.id,to_char(t.booking_date,'YYYY-MM-DD') AS date,t.kind,t.amount_cents,a.name AS account,
      t.source_name,t.note,t.recorded_by,t.recorded_at,(t.voided_at IS NOT NULL) AS voided,
      (SELECT count(*) FROM receipts r WHERE r.transaction_id=t.id)::int AS receipts
      FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE (t.voided_at IS NULL OR $1::boolean) ORDER BY t.sequence_no`,[includeVoided]);
    return {rows:result.rows.map(t=>({id:t.id,date:t.date,kind:t.kind,cents:safeInteger(t.amount_cents),account:t.account,source:t.source_name,note:t.note,by:t.recorded_by,timestamp:t.recorded_at.toISOString(),receipts:t.receipts,voided:t.voided})),skipped:0};
  }
  async #write(v,op,{ownerOnly=false}={}) {
    return tx(this.pool,async db=>{
      await writeLock(db);
      const u=await this.#auth(db,v);
      if(!this.writes)throw fail(503,'WRITES_DISABLED');
      // Roles are enforced here, on the server, whatever the app shows.
      if(u.role==='viewer')throw fail(403,'ROLE_READ_ONLY');
      if(ownerOnly&&u.role!=='owner')throw fail(403,'ROLE_CANNOT_VOID');
      return op(db,u);
    });
  }
  async add(v,x) {
    return this.#write(v,async(db,u)=>{
      const blobs=validateAdd(x,this.clock());
      const prior=(await db.query('SELECT recorded_user_id,voided_at FROM transactions WHERE id=$1',[x.id])).rows[0];
      // Never recycle an ID after void. Same actor retries remain duplicate successes and cannot resurrect it.
      if(prior){if(prior.recorded_user_id!==u.id)throw fail(409,'ID_IN_USE');return {ok:true,duplicate:true};}
      const a=(await db.query('SELECT id FROM accounts WHERE name=$1',[typeof x.account==='string'?x.account:null])).rows[0];
      if(!a||(x.kind==='in'&&!(await db.query('SELECT 1 FROM sources WHERE name=$1',[typeof x.source==='string'?x.source:null])).rowCount))throw fail(400,'INVALID_ACCOUNT_OR_SOURCE');
      await db.query(`INSERT INTO transactions(id,booking_date,kind,amount_cents,account_id,source_name,note,recorded_by,recorded_user_id,recorded_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[x.id,x.date,x.kind,x.cents,a.id,x.kind==='in'?x.source:'',x.note.trim(),u.display_name,u.id,new Date(this.clock())]);
      for(const [i,bytes] of blobs.entries()){
        const storage=await this.receipts.put(bytes);
        await db.query('INSERT INTO receipts(transaction_id,position,storage_id,byte_size,sha256) VALUES($1,$2,$3,$4,$5)',[x.id,i,storage,bytes.length,digest(bytes)]);
      }
      return {ok:true};
    });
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
}
