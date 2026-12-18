import { buildXlsx, cell } from './xlsx.js';
import { translate } from './strings.js';
import { filterRows } from './report.mjs';

const pad = n => String(n).padStart(2, '0');

export function workbookFilename({ lang, date, account, from, to }) {
  const safe = account ? '-' + account.replace(/[\\/:*?"<>|\s]+/g, '-') : '';
  // A file is named for what it holds, so a filtered export is not mistaken for the whole ledger.
  const span = from || to ? '-' + [from || 'start', to || 'end'].join('_') : '';
  return `cash-ledger${safe}${span}-${date}-${lang}.xlsx`;
}

// Builds the workbook from what the ledger already returns: accounts with opening and current
// balances, and the transaction rows. Amounts are written as numbers, dates as dates.
// `filters` narrows the rows exactly as the entries list does, and `period` adds the statement's
// own lines (the range it covers and the balances at both ends) to the summary sheet.
export function ledgerWorkbook({ lang, accounts, rows, account, today, filters, period }) {
  const t = (key, vars) => translate(lang, key, vars);
  const rtl = lang === 'ar';
  const f = filters || {};
  const scoped = account || f.account || '';
  const listed = (accounts || []).filter(a => a.name && (!scoped || a.name === scoped));
  const used = filterRows((rows || []).filter(r => !scoped || r.account === scoped), f);
  const unit = t('money.unit');

  const summary = [[
    cell.header(t('export.account')),
    cell.header(t('export.opening')),
    cell.header(t('export.current')),
  ]];
  for (const a of listed) {
    summary.push([
      cell.text(a.name),
      a.opening == null ? cell.text('') : cell.number(a.opening / 100),
      a.balance == null ? cell.text('') : cell.number(a.balance / 100),
    ]);
  }
  if (listed.length > 1) {
    const opening = listed.every(a => a.opening != null) ? listed.reduce((n, a) => n + a.opening, 0) / 100 : null;
    const current = listed.every(a => a.balance != null) ? listed.reduce((n, a) => n + a.balance, 0) / 100 : null;
    summary.push([
      cell.header(t('export.total')),
      opening == null ? cell.text('') : cell.number(opening),
      current == null ? cell.text('') : cell.number(current),
    ]);
  }
  // The statement's own figures, so the file says what the screen said.
  if (period) {
    const span = period.from && period.to ? t('statement.span', { from: period.from, to: period.to })
      : period.from ? t('statement.fromOnly', { from: period.from })
      : period.to ? t('statement.toOnly', { to: period.to }) : t('export.periodAll');
    summary.push([], [cell.header(t('export.period')), cell.text(span)]);
    summary.push([cell.header(t('export.openingPeriod')), period.opening == null ? cell.text('') : cell.number(period.opening / 100)]);
    summary.push([cell.header(t('export.closingPeriod')), period.closing == null ? cell.text('') : cell.number(period.closing / 100)]);
  }

  const transactions = [[
    cell.header(t('export.date')),
    cell.header(t('export.account')),
    cell.header(t('export.direction')),
    cell.header(t('export.amount') + ' (' + unit + ')'),
    cell.header(t('export.source')),
    cell.header(t('export.note')),
    cell.header(t('export.voided')),
  ]];
  for (const r of used) {
    transactions.push([
      cell.date(r.date),
      cell.text(r.account),
      cell.text(r.kind === 'in' ? t('row.in') : t('row.out')),
      cell.number((r.kind === 'in' ? 1 : -1) * (r.cents / 100)),
      cell.text(r.source || ''),
      cell.text(r.note || ''),
      cell.text(r.voided ? t('export.yes') : t('export.no')),
    ]);
  }

  return {
    filename: workbookFilename({ lang, date: today, account: scoped, from: period ? period.from : f.from, to: period ? period.to : f.to }),
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    base64: buildXlsx([
      { name: t('export.sheetSummary'), rightToLeft: rtl, widths: [26, 18, 18], rows: summary },
      { name: t('export.sheetTransactions'), rightToLeft: rtl, widths: [12, 22, 10, 16, 18, 40, 10], rows: transactions },
    ]),
  };
}

export function todayStamp(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
