import { ApiError } from '../src/state.mjs';
import { MAX_CENTS, MAX_IMAGE } from '../src/ledger-primitives.mjs';
export const txId = id => typeof id === 'string' && /^[0-9a-f-]{32,36}$/.test(id);
export const userId = id => typeof id === 'string' && /^[a-z0-9]{1,12}$/.test(id);
const formats = new Map();
function parts(t,zone) {
  if(!formats.has(zone)) formats.set(zone,new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
  return Object.fromEntries(formats.get(zone).formatToParts(t).map(({type,value})=>[type,value]));
}
export const cairoDay = t => {const p=parts(t,'Africa/Cairo');return `${p.year}-${p.month}-${p.day}`;};
export function day(v) {
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'1900-03-01'||v>'2199-12-31')return null;
  const d=new Date(v+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v?v:null;
}
export const isJpeg = bytes => Buffer.isBuffer(bytes) && bytes.length>=4 && bytes.length<=MAX_IMAGE && bytes[0]===255 && bytes[1]===216 && bytes.at(-2)===255 && bytes.at(-1)===217;
export function decodeImages(images) {
  return images.map(s=>{
    if(typeof s!=='string'||s.length>5592408||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new ApiError(400,'INVALID_IMAGE');
    const bytes=Buffer.from(s,'base64');if(!isJpeg(bytes))throw new ApiError(400,'INVALID_IMAGE');return bytes;
  });
}
export function validateAdd(x,now) {
  if(!x||!txId(x.id)||!Number.isSafeInteger(x.cents)||x.cents<=0||x.cents>MAX_CENTS||typeof x.date!=='string'||!day(x.date)||x.date>cairoDay(now)||!['in','out'].includes(x.kind)||typeof x.note!=='string'||x.note.length>500||(x.kind==='out'&&!x.note.trim())||!Array.isArray(x.images)||x.images.length>4||(x.kind==='in'&&x.images.length))throw new ApiError(400,'INVALID_TRANSACTION');
  return decodeImages(x.images);
}
export function pinPolicy(pin) {
  if(typeof pin!=='string'||!/^\d{8,12}$/.test(pin)||new Set(pin).size<4)return false;
  const asc='01234567890123456789', desc=[...asc].reverse().join('');
  return !asc.includes(pin)&&!desc.includes(pin)&&!/^(.{1,4})\1+$/.test(pin)&&!['12345678','1234567890','987654321','11112222','11223344','12341234'].includes(pin);
}
