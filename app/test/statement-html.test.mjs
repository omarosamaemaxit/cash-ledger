import test from 'node:test';
import assert from 'node:assert/strict';
import { statementFilename, statementHtml } from '../src/statement-html.mjs';
import { statementFor } from '../src/report.mjs';

const rows = [
  { id: 'a', date: '2026-12-02', kind: 'in', cents: 250000, account: 'الخزنة', source: 'تحويل', note: 'دفعة عميل', voided: false },
  { id: 'b', date: '2026-12-09', kind: 'out', cents: 40000, account: 'الخزنة', source: 'إيجار', note: '', voided: false },
];
const result = statementFor({ account: 'الخزنة', opening: 100000, rows, from: '2026-12-01', to: '2026-12-31' });

test('the page is right to left in Arabic and left to right in English', () => {
  const ar = statementHtml({ lang: 'ar', account: 'الخزنة', from: '2026-12-01', to: '2026-12-31', result, today: '2026-12-19' });
  const en = statementHtml({ lang: 'en', account: 'الخزنة', from: '2026-12-01', to: '2026-12-31', result, today: '2026-12-19' });
  assert.match(ar, /<html lang="ar" dir="rtl">/);
  assert.match(en, /<html lang="en" dir="ltr">/);
  assert.match(ar, /charset="utf-8"/);
});

test('the page carries the account, the period, both balances and every movement', () => {
  const html = statementHtml({ lang: 'ar', account: 'الخزنة', from: '2026-12-01', to: '2026-12-31', result, today: '2026-12-19' });
  assert.match(html, /الخزنة/);
  // The period keeps each ISO date as one left-to-right run, marked with isolate characters.
  const plain = html.replace(/[\u2066\u2069]/g, '');
  assert.match(plain, /من 2026-12-01 إلى 2026-12-31/);
  // Opening 1,000.00 + 2,500.00 − 400.00 = 3,100.00, written in Arabic numerals by money().
  assert.ok(html.includes('١٬٠٠٠٫٠٠'));
  assert.ok(html.includes('٣٬١٠٠٫٠٠'));
  assert.match(html, /2026-12-02/);
  assert.match(html, /2026-12-09/);
  assert.match(html, /دفعة عميل/);
  assert.match(html, /إيجار/);
});

test('a note cannot break the page, and an empty period still says so', () => {
  const tricky = statementFor({ account: 'الخزنة', opening: 0, rows: [{ id: 'x', date: '2026-12-03', kind: 'out', cents: 100, account: 'الخزنة', source: '<b>', note: '"><script>alert(1)</script>', voided: false }], from: '2026-12-01', to: '2026-12-31' });
  const html = statementHtml({ lang: 'en', account: 'Cash', from: '2026-12-01', to: '2026-12-31', result: tricky, today: '2026-12-19' });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;b&gt;'));
  const empty = statementHtml({ lang: 'en', account: 'Cash', from: '', to: '', result: statementFor({ account: 'Cash', opening: 0, rows: [], from: '', to: '' }), today: '2026-12-19' });
  assert.match(empty, /No entries on this account in this period/);
  assert.match(empty, /every entry/);
});

test('a pending count is stated, and the file name says what it holds', () => {
  const html = statementHtml({ lang: 'ar', account: 'الخزنة', from: '2026-12-01', to: '2026-12-31', result, pending: 2, today: '2026-12-19' });
  assert.match(html, /٢ قيد/);
  const name = statementFilename({ account: 'خزنة الفرع', from: '2026-12-01', to: '2026-12-31', today: '2026-12-19', lang: 'ar' });
  assert.equal(name, 'statement-خزنة-الفرع-2026-12-01_2026-12-31-2026-12-19-ar.pdf');
  assert.match(statementFilename({ account: '', from: '', to: '', today: '2026-12-19', lang: 'en' }), /^statement-account-start_end-/);
});
