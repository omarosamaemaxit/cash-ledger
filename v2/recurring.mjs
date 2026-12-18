// Recurring entries, posted by the server on the day each rule names.
//
// The planning is a plain function over dates so it can be tested without a database: given a
// rule and today, what does it owe, and which months is it too late for?
import { randomUUID } from 'node:crypto';
import { cairoDay } from './format.mjs';
import { tx, writeLock } from './db.mjs';

// How many months a late posting may still write into: this month and the one before it. An
// older month is closed as far as this ledger is concerned — a rule that missed it is counted
// on the rule and shown to the owner instead of quietly changing a month he has already read.
export const CATCH_UP_MONTHS = 2;

const pad = n => String(n).padStart(2, '0');
const monthText = day => String(day).slice(0, 7);

export const monthOf = day => `${monthText(day)}-01`;

export function monthAfter(period, count = 1) {
  const [year, month] = monthText(period).split('-').map(Number);
  const moved = new Date(Date.UTC(year, month - 1 + count, 1));
  return `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-01`;
}

export function lastDayOf(period) {
  const [year, month] = monthText(period).split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// A day the month does not have — the 31st in February — posts on that month's last day.
export const dueDay = (period, day) => `${monthText(period)}-${pad(Math.min(day, lastDayOf(period)))}`;

// The first month a rule can post into: the month it was written, unless its day had already
// passed by then. A rule never back-dates an entry to before it existed.
export function firstPeriod(day, createdOn) {
  const start = monthOf(createdOn);
  return dueDay(start, day) < String(createdOn) ? monthAfter(start) : start;
}

// What one rule owes on `today`: the postings to make now, and how many older months were let go.
export function planPostings({ day, createdOn, lastPosted, active = true }, today, window = CATCH_UP_MONTHS) {
  if (!active || !createdOn || !today) return { due: [], missed: 0 };
  const current = monthOf(today);
  let period = firstPeriod(day, createdOn);
  if (lastPosted) {
    const next = monthAfter(monthOf(lastPosted));
    if (next > period) period = next;
  }
  const owed = [];
  for (let p = period; p <= current; p = monthAfter(p)) {
    const date = dueDay(p, day);
    if (date > String(today)) break;
    owed.push({ period: p, date });
  }
  const keep = Math.max(0, window);
  const due = owed.slice(Math.max(0, owed.length - keep));
  return { due, missed: owed.length - due.length };
}

// One pass over every active rule. Runs inside a transaction under the ledger's write lock, so it
// never interleaves with an entry someone is recording. Returns what it did; nothing else calls
// the poster, and a second pass the same day posts nothing.
export async function postDue(pool, { now = Date.now(), writes = true, window = CATCH_UP_MONTHS } = {}) {
  // With writes disabled the ledger is closed: rules wait rather than post into it.
  if (!writes) return { skipped: 'WRITES_DISABLED', rules: 0, posted: 0, paused: 0, missed: 0 };
  const today = cairoDay(now);
  return tx(pool, async db => {
    await writeLock(db);
    const rules = (await db.query(`SELECT r.id,r.kind,r.amount_cents,r.account_id,r.source_name,r.note,r.day_of_month,
        r.created_user_id,to_char(r.created_on,'YYYY-MM-DD') AS created_on,
        to_char(r.last_posted_period,'YYYY-MM-DD') AS last_posted, a.id AS live_account
      FROM recurring_rules r LEFT JOIN accounts a ON a.id=r.account_id
      WHERE r.active ORDER BY r.created_on, r.id FOR UPDATE OF r`)).rows;
    let posted = 0, paused = 0, missed = 0;
    for (const rule of rules) {
      // The account was deleted after the rule was written: stop the rule and say why, instead of
      // failing on every pass or silently dropping the month.
      if (!rule.account_id || rule.live_account === null) {
        await db.query("UPDATE recurring_rules SET active=false,paused_reason='account_deleted' WHERE id=$1", [rule.id]);
        paused++;
        continue;
      }
      const plan = planPostings({
        day: rule.day_of_month, createdOn: rule.created_on, lastPosted: rule.last_posted, active: true,
      }, today, window);
      for (const item of plan.due) {
        const inserted = await db.query(`INSERT INTO transactions(id,booking_date,kind,amount_cents,account_id,source_name,note,recorded_by,recorded_user_id,recorded_at,recurring_rule_id,recurring_period)
          VALUES($1,$2,$3,$4,$5,$6,$7,'',$8,$9,$10,$11)
          ON CONFLICT (recurring_rule_id,recurring_period) WHERE recurring_rule_id IS NOT NULL DO NOTHING`,
          [randomUUID(), item.date, rule.kind, rule.amount_cents, rule.account_id, rule.source_name, rule.note,
            rule.created_user_id, new Date(now), rule.id, item.period]);
        posted += inserted.rowCount;
        await db.query('UPDATE recurring_rules SET last_posted_period=$2 WHERE id=$1', [rule.id, item.period]);
      }
      if (plan.missed) {
        missed += plan.missed;
        await db.query('UPDATE recurring_rules SET missed_months=missed_months+$2 WHERE id=$1', [rule.id, plan.missed]);
      }
    }
    return { rules: rules.length, posted, paused, missed };
  });
}

// The poster the API runs: once at startup, then on a timer. It belongs to the server, not to the
// phone, which is the whole point — the rule posts while his phone is off.
export function startRecurringPoster({ pool, writes, log = console, everyMinutes = 30 }) {
  const pass = () => {
    postDue(pool, { writes }).then(result => {
      if (result.posted || result.paused || result.missed) log.log(JSON.stringify({ event: 'recurring_pass', ...result }));
    }).catch(error => log.error(JSON.stringify({ event: 'recurring_failed', code: error?.code || 'ERROR' })));
  };
  const timer = setInterval(pass, Math.max(5, everyMinutes) * 60_000);
  if (typeof timer.unref === 'function') timer.unref();
  pass();
  return () => clearInterval(timer);
}
