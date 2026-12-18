import { randomBytes, scrypt as nodeScrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ApiError } from '../src/state.mjs';
const scrypt=promisify(nodeScrypt);
const opts={N:65536,r:8,p:2,maxmem:96*1024*1024};
const scheme='scrypt-v1';
const dummy=`${scheme}$${'0'.repeat(64)}$${'0'.repeat(64)}`;
const HEX=/^[0-9a-f]{64}$/;
let pending=0;

export function normalizeUsername(v) {
  if(typeof v!=='string')return null;
  const n=v.trim().toLowerCase();
  return /^[a-z][a-z0-9._-]{2,31}$/.test(n)?n:null;
}
function canonical(v) {
  if(typeof v!=='string'||v.length>256)return null;
  const n=v.normalize('NFC');
  return [...n].length<=128&&!/[\u0000-\u001f\u007f]/.test(n)?n:null;
}
const obvious=new Set(['password','password123','password1234','password12345','123456789012','qwerty123456','qwertyuiop123','letmein123456','adminadmin123','iloveyou1234','correcthorsebatterystaple','كلمةالمرور','كلمةالسر']);
export function allowedPassword(v,username) {
  const n=canonical(v);
  if(n===null||[...n].length<12||[...n.trim()].length===0)return false;
  const flat=n.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  if(obvious.has(flat)||/^(.{1,5})\1+$/u.test(flat)||/^[0-9]+$/.test(flat)||/^(?:qwerty|asdfgh|password|passw0rd|123456|admin|letmein)[0-9!]*$/i.test(flat))return false;
  return !username || !(flat===username.replace(/[^a-z0-9]/g,'')||flat===username.replace(/[^a-z0-9]/g,'')+'123456789');
}
async function derive(pass,salt) {
  if(pending>=2)throw new ApiError(503,'BUSY');
  pending++;
  try{return await scrypt(pass,Buffer.from(salt,'hex'),32,opts);}
  finally{pending--;}
}
export async function hashPassword(v,username) {
  if(!allowedPassword(v,username))throw new ApiError(400,'PASSWORD_POLICY');
  const salt=randomBytes(32).toString('hex');
  return `${scheme}$${salt}$${(await derive(canonical(v),salt)).toString('hex')}`;
}
export async function verifyPassword(v, stored) {
  const n=canonical(v), s=typeof stored==='string'?stored.split('$'):[];
  const valid=s.length===3&&s[0]===scheme&&HEX.test(s[1])&&HEX.test(s[2]);
  const [_,salt,want]=valid?s:dummy.split('$');
  const match=timingSafeEqual(await derive(n??'invalid-password',salt),Buffer.from(want,'hex'));
  return n!==null&&valid&&match;
}
