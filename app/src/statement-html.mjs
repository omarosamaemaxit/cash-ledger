// The statement as a page: what the phone prints to PDF and hands to the share sheet, so it can
// go to WhatsApp or anywhere else. Plain HTML with the statement's own numbers, built from the
// same result the screen shows, so the file and the screen cannot disagree.
import { money, translate } from './strings.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const amount = (cents, lang) => (cents == null ? '—' : money(cents, lang));

// A date written the same way round in both directions. Inside an Arabic paragraph a bare
// 2026-12-01 can be reordered on the page; the isolate characters keep it one left-to-right run.
const iso = value => (value ? `\u2066${value}\u2069` : value);

export function statementFilename({ account, from, to, today, lang }) {
  const safe = value => String(value || '').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 40);
  const span = [from || 'start', to || 'end'].join('_');
  return `statement-${safe(account) || 'account'}-${safe(span)}-${safe(today)}-${safe(lang)}.pdf`;
}

// `result` is exactly what report.mjs statementFor returns: opening, closing, the movements with
// the balance after each one, and the totals.
export function statementHtml({ lang = 'ar', account, from, to, result, pending = 0, today = '', title }) {
  const t = (key, vars) => translate(lang, key, vars);
  const rtl = lang === 'ar';
  // Counts read the way the app writes them: Arabic-Indic digits in Arabic, Latin in English.
  const count = new Intl.NumberFormat(rtl ? 'ar-EG' : 'en-EG').format(pending);
  const rows = (result && result.movements) || [];
  const span = from && to ? t('statement.span', { from: iso(from), to: iso(to) })
    : from ? t('statement.fromOnly', { from: iso(from) })
      : to ? t('statement.toOnly', { to: iso(to) }) : t('export.periodAll');
  const heading = title || t('statement.title');
  const body = rows.map(row => {
    const incoming = row.kind === 'in';
    return `<tr>
      <td class="num">${escape(iso(row.date))}</td>
      <td>${escape(incoming ? t('row.in') : t('row.out'))}</td>
      <td class="num ${incoming ? 'in' : 'out'}">${incoming ? '+' : '−'} ${escape(amount(row.cents, lang))}</td>
      <td>${escape(row.source || '')}</td>
      <td>${escape(row.note || '')}</td>
      <td class="num">${escape(amount(row.running, lang))}</td>
    </tr>`;
  }).join('');
  const empty = rows.length ? '' : `<tr><td colspan="6" class="empty">${escape(t('statement.empty'))}</td></tr>`;
  const pendingNote = pending > 0 ? `<p class="note">${escape(t('pdf.pendingNote', { n: count }))}</p>` : '';
  return `<!doctype html>
<html lang="${rtl ? 'ar' : 'en'}" dir="${rtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(heading)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #10241A; background: #FFFFFF;
    font-family: "Noto Naskh Arabic", "Noto Sans Arabic", "Droid Arabic Naskh", "Segoe UI", "Helvetica Neue", Arial, sans-serif;
    font-size: 12px; line-height: 1.5; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  header { border-bottom: 2px solid #094507; padding-bottom: 8px; margin-bottom: 12px; }
  h1 { margin: 0; font-size: 19px; }
  .sub { margin: 3px 0 0; color: #54695C; font-size: 12px; }
  .cards { display: flex; gap: 8px; margin: 0 0 12px; }
  .card { flex: 1; border: 1px solid #D5E3D9; border-radius: 8px; padding: 7px 9px; }
  .card b { display: block; font-size: 14px; margin-top: 2px; font-variant-numeric: tabular-nums; }
  .card span { color: #54695C; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; }
  thead th { background: #EEF4EF; text-align: start; font-size: 11px; padding: 6px 7px; border-bottom: 1px solid #C9DCCD; }
  tbody td { padding: 6px 7px; border-bottom: 1px solid #E4EDE6; vertical-align: top; }
  tbody tr { page-break-inside: avoid; }
  .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .in { color: #0B6B3A; font-weight: 700; }
  .out { color: #9E2B1F; font-weight: 700; }
  .empty { color: #54695C; text-align: center; padding: 14px 0; }
  .note { color: #7A5B00; background: #FFF6DA; border: 1px solid #E8D79A; border-radius: 8px; padding: 7px 9px; margin: 10px 0 0; }
  footer { margin-top: 14px; border-top: 1px solid #D5E3D9; padding-top: 6px; color: #54695C; font-size: 10px; display: flex; justify-content: space-between; }
</style>
</head>
<body>
  <header>
    <h1>${escape(heading)}</h1>
    <p class="sub">${escape(account || '')} · ${escape(span)}</p>
  </header>
  <section class="cards">
    <div class="card"><span>${escape(t('statement.openingLabel'))}</span><b>${escape(amount(result ? result.opening : null, lang))}</b></div>
    <div class="card"><span>${escape(t('statement.in'))}</span><b>${escape(amount(result ? result.inCents : null, lang))}</b></div>
    <div class="card"><span>${escape(t('statement.out'))}</span><b>${escape(amount(result ? result.outCents : null, lang))}</b></div>
    <div class="card"><span>${escape(t('statement.closingLabel'))}</span><b>${escape(amount(result ? result.closing : null, lang))}</b></div>
  </section>
  <table>
    <thead><tr>
      <th>${escape(t('export.date'))}</th>
      <th>${escape(t('export.direction'))}</th>
      <th>${escape(t('export.amount'))}</th>
      <th>${escape(t('export.source'))}</th>
      <th>${escape(t('export.note'))}</th>
      <th>${escape(t('statement.running'))}</th>
    </tr></thead>
    <tbody>${body}${empty}</tbody>
  </table>
  ${pendingNote}
  <footer>
    <span>${escape(t('app.title'))}</span>
    <span>${escape(t('pdf.generated', { date: iso(today) }))}</span>
  </footer>
</body>
</html>`;
}
