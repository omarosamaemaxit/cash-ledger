import { buildXlsx, cell } from './xlsx.js';
import { translate } from './strings.js';

const pad = n => String(n).padStart(2, '0');

export function workbookFilename({ lang, date, account }) {
  const safe = account ? '-' + account.replace(/[\\/:*?"<>|\s]+/g, '-') : '';
  return `cash-ledger${safe}-${date}-${lang}.xlsx`;
}

// Builds the workbook from what the ledger already returns: accounts with opening and current
// balances, and the transaction rows. Amounts are written as numbers, dates as dates.
export function ledgerWorkbook({ lang, accounts, rows, account, today }) {
  const t = key => translate(lang, key);
  const rtl = lang === 'ar';
  const listed = accounts.filter(a => a.name && (!account || a.name === account));
  const used = rows.filter(r => !account || r.account === account);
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
    filename: workbookFilename({ lang, date: today, account }),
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
