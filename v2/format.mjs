import { ApiError } from '../src/state.mjs';
import { MAX_CENTS, MAX_DOCUMENT, MAX_IMAGE } from '../src/ledger-primitives.mjs';
export const txId = id => typeof id === 'string' && /^[0-9a-f-]{32,36}$/.test(id);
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
// The fields an entry carries, whatever created it: a new one, or one being edited later.
// Returns them normalized; anything a ledger row cannot hold is refused here. The two "must name"
// rules can be waived for an edit that leaves the field they are about exactly as it was, so an
// entry recorded before those rules existed can still be corrected instead of frozen.
export function validateFields(x,now,rules={}) {
  if(!x||!Number.isSafeInteger(x.cents)||x.cents<=0||x.cents>MAX_CENTS||typeof x.date!=='string'||!day(x.date)||x.date>cairoDay(now)||!['in','out'].includes(x.kind)||typeof x.note!=='string'||x.note.length>500)throw new ApiError(400,'INVALID_TRANSACTION');
  const source=typeof x.source==='string'?x.source.trim():'';
  if(source.length>100)throw new ApiError(400,'INVALID_TRANSACTION');
  // Money in names its source; money out names a reason from the expense list or a note.
  if(x.kind==='in'&&!source&&rules.inSource!==false)throw new ApiError(400,'INVALID_TRANSACTION');
  if(x.kind==='out'&&!source&&!x.note.trim()&&rules.outReason!==false)throw new ApiError(400,'INVALID_TRANSACTION');
  return {date:x.date,kind:x.kind,cents:x.cents,source,note:x.note.trim()};
}
// Photos and a PDF belong to any entry: money out has always carried them, and money in now does
// too, on the same limits and the same reading path.
export function validateAdd(x,now) {
  if(!x||!txId(x.id)||!Array.isArray(x.images)||x.images.length>4)throw new ApiError(400,'INVALID_TRANSACTION');
  validateFields(x,now);
  return decodeImages(x.images);
}

// A PDF, as far as the server can tell before rendering it: the header every PDF starts with, and
// a size a phone can upload and the ledger is willing to hold.
export const isPdf = bytes => Buffer.isBuffer(bytes) && bytes.length >= 8 && bytes.length <= MAX_DOCUMENT &&
  bytes.subarray(0, 5).toString('latin1') === '%PDF-';
export function decodeDocument(data) {
  if (typeof data !== 'string' || !data.length || data.length > Math.ceil(MAX_DOCUMENT / 3) * 4 + 4) throw new ApiError(400, 'INVALID_DOCUMENT');
  const bytes = Buffer.from(data, 'base64');
  if (!isPdf(bytes)) throw new ApiError(400, 'INVALID_DOCUMENT');
  return bytes;
}
// The name the file had, kept for the list and for sharing it back. It is never used as a path.
export function documentName(value) {
  const text = typeof value === 'string' ? value.trim().replace(/[\u0000-\u001f\u007f]/g, '') : '';
  return [...text].slice(0, 120).join('');
}
