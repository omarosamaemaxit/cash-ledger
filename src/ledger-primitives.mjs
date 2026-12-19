export const MAX_CENTS = 999999999999, MAX_IMAGE = 4_194_304, MAX_DOCUMENT = 10_485_760;

export function cents(v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const n = Math.round(v * 100);
  return Number.isSafeInteger(n) && Math.abs(n) <= MAX_CENTS && Math.abs(v - n / 100) < 0.00001 ? n : null;
}
