export const FALLBACK_USERS = Object.freeze([
  { id: 'ahmed', name: 'أحمد' }, { id: 'omar', name: 'عمر' }, { id: 'member3', name: 'المستخدم الثالث' },
]);
export const DEFAULT_BASE = 'https://cash.it.nds-technology.com';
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
    if (!cfg.allowed && (token || (path === '/v1/auth/login' || path === '/v1/auth/activate'))) throw new APIError('INSECURE');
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
  async function authOptions() {
    try { return await request('/v1/auth/options'); }
    catch (e) { if (e.status === 404) return { users:FALLBACK_USERS }; throw e; }
  }
  return { request, authOptions,
    options: async () => (await authOptions()).users,
    activate: (account, code, pin) => request('/v1/auth/activate', { method: 'POST', body: { account, code, pin } }),
    login: (account, pin) => request('/v1/auth/login', { method: 'POST', body: { account, pin } }),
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
export const ERROR_COPY = {
  INVALID_ENROLLMENT: 'كود التفعيل مش صحيح أو صلاحيته انتهت.', PIN_POLICY: 'اختار رمز من ٨ إلى ١٢ رقم، من غير تكرار أو تسلسل.',
  AUTH_REQUIRED: 'الجلسة انتهت. سجّل الدخول من جديد.', INVALID_LOGIN: 'الحساب أو رمز الدخول غير صحيح.',
  RATE_LIMITED: 'محاولات كثيرة. جرّب تاني بعد شوية.', OFFLINE: 'مش قادرين نوصل للسيرفر. اتأكد إنك على نفس الشبكة وجرب تاني.',
  TIMEOUT: 'السيرفر اتأخر في الرد. اتأكد من الشبكة وجرب تاني.', INSECURE: 'تسجيل الدخول على العنوان ده يحتاج HTTPS أو إعداد الشبكة المحلية.', ADDRESS: 'عنوان السيرفر غير صحيح.',
  WRITES_DISABLED: 'السيرفر للقراءة فقط حالياً. بياناتك ما اتغيرتش.', WRITE_REVIEW_REQUIRED: 'الكتابة متوقفة لحين مراجعة آخر عملية على الشيت.', BUSY: 'السيرفر مشغول. جرّب تاني بعد لحظات.',
  INVALID_ACCOUNT_OR_SOURCE: 'اختار حساب ومصدر من القائمة.', INVALID_TRANSACTION: 'راجع تاريخ الحركة والمبلغ والبيانات المطلوبة.',
  INVALID_IMAGE: 'الإيصال لازم يكون صورة JPEG بحجم لا يزيد عن ٤ ميجا.', BODY_TOO_LARGE: 'حجم الإيصالات أكبر من المسموح.',
  INVALID_TRANSACTION_ID: 'معرّف الحركة غير صالح.', ID_IN_USE: 'معرّف الحركة مستخدم. راجع قائمة الحركات قبل إعادة المحاولة.',
  NOT_FOUND: 'العنصر غير موجود أو لم يعد متاحاً.', AMOUNT_INVALID: 'المبلغ لازم يكون صحيح وبحد أقصى رقمين بعد العلامة.', ACCOUNT_UNKNOWN: 'الحساب غير موجود.',
  RECEIPT_STORAGE_ERROR: 'تعذّر تحميل الإيصال من السيرفر.',
  GOOGLE_ERROR: 'تعذّر الوصول لبيانات الشيت. جرّب تاني.', INTERNAL_ERROR: 'حصل خطأ في السيرفر. جرّب تاني.', REQUEST_ERROR: 'العملية لم تكتمل. جرّب تاني.',
};
export const errorText = error => ERROR_COPY[error?.code] ?? ERROR_COPY.REQUEST_ERROR;
