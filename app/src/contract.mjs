export const DEFAULT_BASE = 'https://cash.inmyhome.qzz.io';
export const MAX_CENTS = 999999999999;

export class APIError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}
function privateHost(host) {
  return host === 'localhost' || host === '[::1]' || host.endsWith('.local') ||
    /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}
export function baseConfig(raw = DEFAULT_BASE, allowHttp = false) {
  const url = new URL(raw.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new APIError('ADDRESS');
  const http = url.protocol === 'http:';
  return { url: url.origin, http, allowed: !http || (allowHttp && privateHost(url.hostname.toLowerCase())) };
}
export function apiFor(cfg, fetcher = fetch) {
  async function request(path, { method = 'GET', token, body, timeout = 18_000 } = {}) {
    if (!cfg.allowed && (token || path === '/v1/auth/login')) throw new APIError('INSECURE');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    let res;
    try {
      res = await fetcher(cfg.url + path, { method, signal: ctl.signal, redirect: 'error',
        headers: { accept: 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (res.url && !res.url.startsWith(cfg.url + '/')) throw new APIError('ADDRESS');
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new APIError(json?.code ?? 'REQUEST_ERROR', res.status);
      if (!json) throw new APIError('REQUEST_ERROR', res.status);
      return json;
    } catch (error) {
      if (error instanceof APIError) throw error;
      throw new APIError(error.name === 'AbortError' ? 'TIMEOUT' : 'OFFLINE');
    } finally { clearTimeout(timer); }
  }
  return { request,
    login: (username, password) => request('/v1/auth/login', { method: 'POST', body: { username, password } }),
    users: token => request('/v1/admin/users',{token}),
    createUser: (token, body) => request('/v1/admin/users',{token,body,method:'POST'}),
    resetUser: (token, id, password) => request('/v1/admin/users/'+encodeURIComponent(id)+'/password',{token,body:{password},method:'PUT'}),
    deactivateUser: (token, id) => request('/v1/admin/users/'+encodeURIComponent(id)+'/deactivate',{token,method:'POST'}),
    reactivateUser: (token, id) => request('/v1/admin/users/'+encodeURIComponent(id)+'/reactivate',{token,method:'POST'}),
    deleteUser: (token, id) => request('/v1/admin/users/'+encodeURIComponent(id),{token,method:'DELETE'}),
    session: token => request('/v1/auth/session', { token }),
    logout: token => request('/v1/auth/logout', { method: 'POST', token }),
    accounts: token => request('/v1/accounts', { token }),
    transactions: token => request('/v1/transactions', { token }),
    add: (token, body) => request('/v1/transactions', { method: 'POST', token, body, timeout: 75_000 }),
    opening: (token, account, cents) => request('/v1/accounts/opening-balance', { method: 'PUT', token, body: { account, amount: cents / 100 } }),
    void: (token, id) => request('/v1/transactions/' + encodeURIComponent(id) + '/void', { method: 'POST', token }),
    receiptURL: (id, ix) => cfg.url + '/v1/transactions/' + encodeURIComponent(id) + '/receipts/' + ix,
  };
}

export function latin(s) {
  return s.replace(/[٠-٩۰-۹]/g, c => String('٠١٢٣٤٥٦٧٨٩'.includes(c) ? c.charCodeAt(0) - 0x660 : c.charCodeAt(0) - 0x6f0));
}
export function parseCents(value) {
  const s = latin(String(value)).trim().replaceAll('٫', '.').replace(/[٬,]/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return null;
  const [units, fraction = ''] = s.split('.');
  const n = Number(units) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(n) && n <= MAX_CENTS ? n : null;
}
export function cairoDate(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(now);
  const get = t => p.find(x => x.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function newest(rows) {
  return rows.slice().reverse().sort((a,b) => b.date.localeCompare(a.date) || b.timestamp.localeCompare(a.timestamp));
}
export const ROLE_LABELS = { owner:'مالك', member:'عضو', viewer:'قارئ' };

export const ERROR_COPY = {
  PASSWORD_POLICY:'اختار كلمة سر قوية من ١٢ إلى ١٢٨ حرف. ممكن تستخدم عبارة طويلة سهلة تفتكرها.',
  INVALID_USER:'راجع اسم المستخدم والاسم الظاهر.', USERNAME_IN_USE:'اسم المستخدم موجود بالفعل.', USER_INACTIVE:'الحساب موقوف.',
  OWNER_REQUIRED:'إدارة المستخدمين للمالك فقط.', CANNOT_MANAGE_SELF:'مش ممكن توقف حسابك أو تعيد تعيين كلمة سره من هنا.',
  ROLE_READ_ONLY:'حسابك للقراءة فقط. مش مسموح تسجّل أو تعدّل أي حاجة.', ROLE_CANNOT_VOID:'إلغاء الحركات للمالك فقط. تواصل مع المالك.',
  USER_HAS_DATA:'الحساب ده له حركات أو أرصدة افتتاحية أو مصادر مسجّلة، فمش ممكن يتحذف. أوقفه بدل الحذف.',
  AUTH_REQUIRED: 'الجلسة انتهت. سجّل الدخول من جديد.', INVALID_LOGIN: 'اسم المستخدم أو كلمة السر غير صحيحة.',
  RATE_LIMITED: 'محاولات كثيرة. جرّب تاني بعد شوية.', OFFLINE: 'مش قادرين نوصل للسيرفر. اتأكد إنك على نفس الشبكة وجرب تاني.',
  TIMEOUT: 'السيرفر اتأخر في الرد. اتأكد من الشبكة وجرب تاني.', INSECURE: 'تسجيل الدخول على العنوان ده يحتاج HTTPS أو إعداد الشبكة المحلية.', ADDRESS: 'عنوان السيرفر غير صحيح.',
  WRITES_DISABLED: 'السيرفر للقراءة فقط حالياً. بياناتك ما اتغيرتش.', BUSY: 'السيرفر مشغول. جرّب تاني بعد لحظات.',
  INVALID_ACCOUNT_OR_SOURCE: 'اختار حساب ومصدر من القائمة.', INVALID_TRANSACTION: 'راجع تاريخ الحركة والمبلغ والبيانات المطلوبة.',
  INVALID_IMAGE: 'الإيصال لازم يكون صورة JPEG بحجم لا يزيد عن ٤ ميجا.', BODY_TOO_LARGE: 'حجم الإيصالات أكبر من المسموح.',
  INVALID_TRANSACTION_ID: 'معرّف الحركة غير صالح.', ID_IN_USE: 'معرّف الحركة مستخدم. راجع قائمة الحركات قبل إعادة المحاولة.',
  NOT_FOUND: 'العنصر غير موجود أو لم يعد متاحاً.', AMOUNT_INVALID: 'المبلغ لازم يكون صحيح وبحد أقصى رقمين بعد العلامة.', ACCOUNT_UNKNOWN: 'الحساب غير موجود.',
  RECEIPT_STORAGE_ERROR: 'تعذّر تحميل الإيصال من السيرفر.',
  INTERNAL_ERROR: 'حصل خطأ في السيرفر. جرّب تاني.', REQUEST_ERROR: 'العملية لم تكتمل. جرّب تاني.',
};
export const errorText = error => ERROR_COPY[error?.code] ?? ERROR_COPY.REQUEST_ERROR;
