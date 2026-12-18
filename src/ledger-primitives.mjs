import { createHmac } from 'node:crypto';

export const IN = 'الوارد', OUT = 'المصروف';
export const MAX_CENTS = 999999999999, MAX_IMAGE = 4_194_304;
// Same three choices already displayed on the legacy sign-in screen; never read Users before authentication.
export const LOGIN_OPTIONS = Object.freeze([
  Object.freeze({ id: 'ahmed', name: 'أحمد' }),
  Object.freeze({ id: 'omar', name: 'عمر' }),
  Object.freeze({ id: 'member3', name: 'المستخدم الثالث' }),
]);

export function cents(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const n = Math.round(v * 100);
  return Number.isSafeInteger(n) && Math.abs(n) <= MAX_CENTS && Math.abs(v - n / 100) < 0.00001 ? n : null;
}

export const pinHash = (id, pin, salt, pepper) => createHmac('sha256', pepper).update(`pin-v1:${id}:${salt}:${pin}`, 'utf8').digest('hex');
