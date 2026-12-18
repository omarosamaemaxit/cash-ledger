import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../src/state.mjs';
import { cents, pinHash } from '../src/ledger-primitives.mjs';
import { accountRows, authLock, digest, safeInteger, totalOf, tx, writeLock } from './db.mjs';
import { isJpeg, pinPolicy, txId, userId, validateAdd } from './format.mjs';

const HEX = /^[0-9a-f]{64}$/;
const same = (a,b) => typeof a==='string'&&typeof b==='string'&&HEX.test(a)&&HEX.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const fail = (status,code) => new ApiError(status,code);
function tokenParts(v) {
  if(typeof v!=='string'||v.length>77)return [];
  const [u,s,extra]=v.split('.');return extra===undefined&&userId(u)&&HEX.test(s||'')?[u,s]:[];
}
const windowMs=900_000, sessionMs=28_800_000;
const tokenFor = async (db,user,now) => {
  const secret=randomBytes(32).toString('hex'), until=new Date(now+sessionMs);
  await db.query(`INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,$3)
    ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at`,[user.id,digest(secret),until]);
  return {ok:true,token:`${user.id}.${secret}`,name:user.display_name,role:user.role,expiresAt:until.toISOString()};
};

export class PgLedger {
  constructor({pool,receipts,pepper,writes=true,clock=Date.now}) {Object.assign(this,{pool,receipts,pepper,writes,clock});}
  async ready() {await this.pool.query('SELECT 1 FROM schema_migrations LIMIT 1');}
  async options() {return (await this.pool.query('SELECT id, login_label AS name FROM users ORDER BY display_order')).rows;}
  async #attempt(account,action) {
    const result=await tx(this.pool,async db=>{
      await authLock(db);
      const now=this.clock(), id=userId(account) ? account : '';
      const candidate=id ? (await db.query('SELECT * FROM users WHERE id=$1',[id])).rows[0] : null;
      const keys=['global','user:'+(candidate?.id||'unknown')], limits=[24,6];
      const prior=new Map((await db.query('SELECT bucket,attempts,until_at FROM login_counters WHERE bucket=ANY($1::text[])',[keys])).rows.map(r=>[r.bucket,r]));
      const current=keys.map(k=>{const p=prior.get(k);return p&&+p.until_at>now?p:{attempts:0,until_at:new Date(now+windowMs)};});
      const blocked=current.filter((r,i)=>r.attempts>=limits[i]);
      if(blocked.length){const e=fail(429,'RATE_LIMITED');e.retryAfter=Math.ceil((Math.max(...blocked.map(x=>+x.until_at))-now)/1000);return e;}
      for(let i=0;i<keys.length;i++)await db.query(`INSERT INTO login_counters(bucket,attempts,until_at) VALUES($1,$2,$3)
        ON CONFLICT(bucket) DO UPDATE SET attempts=excluded.attempts,until_at=excluded.until_at`,[keys[i],current[i].attempts+1,current[i].until_at]);
      const r=await action(db,candidate,now);
      if(!(r instanceof ApiError))await db.query('DELETE FROM login_counters WHERE bucket=$1',[keys[1]]);
      return r; // Rejected auth attempts must commit their counters, then return the error.
    });
    if(result instanceof ApiError)throw result;
    return result;
  }
  login(account,pin) {
    return this.#attempt(account,async(db,u,now)=>{
      if(!u?.active||!u.pin_hash||typeof pin!=='string'||!/^\d{8,12}$/.test(pin)||!same(pinHash(u.id,pin,u.pin_salt,this.pepper),u.pin_hash))return fail(401,'INVALID_LOGIN');
      return tokenFor(db,u,now);
    });
  }
  activate(account,code,pin) {
    return this.#attempt(account,async(db,u,now)=>{
      if(!u?.active||u.pin_hash||typeof code!=='string'||!(/^[a-f0-9]{32}$/i.test(code)))return fail(401,'INVALID_ENROLLMENT');
      const row=(await db.query('SELECT code_hash,expires_at FROM enrollment WHERE user_id=$1',[u.id])).rows[0];
      if(!row||+row.expires_at<=now||!same(digest(code.toLowerCase()),row.code_hash))return fail(401,'INVALID_ENROLLMENT');
      if(!pinPolicy(pin))return fail(400,'PIN_POLICY');
      const salt=randomBytes(32).toString('hex'), hash=pinHash(u.id,pin,salt,this.pepper);
      await db.query('UPDATE users SET pin_hash=$1,pin_salt=$2 WHERE id=$3',[hash,salt,u.id]);
      await db.query('DELETE FROM enrollment WHERE user_id=$1',[u.id]);
      return tokenFor(db,u,now);
    });
  }
  async issue(account) {
    if(!userId(account))throw fail(400,'UNKNOWN_USER');
    return tx(this.pool,async db=>{
      await authLock(db);
      const u=(await db.query('SELECT id,active,pin_hash FROM users WHERE id=$1',[account])).rows[0];
      if(!u?.active)throw fail(404,'UNKNOWN_USER');
      if(u.pin_hash)throw fail(409,'ALREADY_ENROLLED');
      const code=randomBytes(16).toString('hex'), expires=new Date(this.clock()+30*60_000);
      await db.query(`INSERT INTO enrollment(user_id,code_hash,expires_at) VALUES($1,$2,$3)
       ON CONFLICT(user_id) DO UPDATE SET code_hash=excluded.code_hash,expires_at=excluded.expires_at`,[account,digest(code),expires]);
      await db.query('DELETE FROM login_counters WHERE bucket=$1',['user:'+account]);
      return {code,expiresAt:expires.toISOString()};
    });
  }
  async #auth(db,v) {
    const [id,secret]=tokenParts(v);
    if(!id)throw fail(401,'AUTH_REQUIRED');
    const u=(await db.query(`SELECT u.id,u.display_name,u.role,s.expires_at,s.token_hash FROM users u
      JOIN sessions s ON s.user_id=u.id WHERE u.active AND u.pin_hash IS NOT NULL AND u.id=$1 AND s.expires_at>$2`,[id,new Date(this.clock())])).rows[0];
    if(!u||!same(digest(secret),u.token_hash))throw fail(401,'AUTH_REQUIRED');
    return u;
  }
  async session(v) {const u=await this.#auth(this.pool,v);return {name:u.display_name,role:u.role,expiresAt:u.expires_at.toISOString()};}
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
  async transactions(v) {
    await this.session(v);
    const result=await this.pool.query(`SELECT t.id,to_char(t.booking_date,'YYYY-MM-DD') AS date,t.kind,t.amount_cents,a.name AS account,
      t.source_name,t.note,t.recorded_by,t.recorded_at,(SELECT count(*) FROM receipts r WHERE r.transaction_id=t.id)::int AS receipts
      FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE t.voided_at IS NULL ORDER BY t.sequence_no`);
    return {rows:result.rows.map(t=>({id:t.id,date:t.date,kind:t.kind,cents:safeInteger(t.amount_cents),account:t.account,source:t.source_name,note:t.note,by:t.recorded_by,timestamp:t.recorded_at.toISOString(),receipts:t.receipts})),skipped:0};
  }
  async #write(v,op) {
    return tx(this.pool,async db=>{
      await writeLock(db);
      const u=await this.#auth(db,v);
      if(!this.writes)throw fail(503,'WRITES_DISABLED');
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
    return this.#write(v,async db=>{
      const name=typeof x?.account==='string'?x.account.trim():'';
      if(!name)throw fail(400,'ACCOUNT_UNKNOWN');
      const amount=x?.amount;
      const n=typeof amount==='number'?amount:typeof amount==='string'&&amount.trim()?Number(amount.replace(/,/g,'')):NaN;
      const value=cents(n);
      if(value===null||n<0)throw fail(400,'AMOUNT_INVALID');
      if(!(await db.query('UPDATE accounts SET opening_cents=$1 WHERE name=$2',[value,name])).rowCount)throw fail(400,'ACCOUNT_UNKNOWN');
      return {ok:true,account:name,opening:value/100};
    });
  }
  async void(v,id) {
    return this.#write(v,async(db,u)=>{
      if(!txId(id))throw fail(400,'INVALID_TRANSACTION_ID');
      if(!(await db.query(`UPDATE transactions SET voided_user_id=$2,voided_by=$3,voided_at=$4 WHERE id=$1 AND voided_at IS NULL`,[id,u.id,u.display_name,new Date(this.clock())])).rowCount)throw fail(404,'NOT_FOUND');
      return {ok:true,id};
    });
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
