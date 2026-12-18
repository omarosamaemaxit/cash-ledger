-- Recurring entries: a rule carries the amount, the account, the reason and the day of the month,
-- and the server posts it on its day. The rule lives in Postgres and is posted by the API process,
-- so it happens whether or not his phone is on.
--
-- Two things the ledger must not lose:
--   * an entry that was posted automatically says so after its rule is deleted. That is why the
--     transaction keeps the rule id without a foreign key: the rule is deleted for real, the
--     record of what it posted is not rewritten.
--   * a rule can post at most once for a month. The unique index below is what enforces it, so a
--     second pass of the poster, a restart, or two API processes cannot double-post.

CREATE TABLE recurring_rules (
  id text PRIMARY KEY CHECK (id ~ '^[0-9a-f-]{32,36}$'),
  kind text NOT NULL CHECK (kind IN ('in','out')),
  amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 999999999999),
  -- The account row can go away. The rule keeps the name it was written with so the app can say
  -- which account is missing, and the foreign key clears itself instead of blocking the delete.
  account_id bigint REFERENCES accounts(id) ON DELETE SET NULL,
  account_name text NOT NULL CHECK (length(btrim(account_name)) > 0),
  source_name text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  day_of_month smallint NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
  active boolean NOT NULL DEFAULT true,
  paused_reason text CHECK (paused_reason IS NULL OR paused_reason IN ('paused','account_deleted')),
  -- Months a late posting refused to reach back into, because they were already closed.
  missed_months integer NOT NULL DEFAULT 0 CHECK (missed_months >= 0),
  last_posted_period date CHECK (last_posted_period IS NULL OR last_posted_period = date_trunc('month', last_posted_period)::date),
  created_user_id text REFERENCES users(id) ON DELETE SET NULL,
  created_label text NOT NULL DEFAULT '',
  -- The Cairo day the rule was written. A rule never back-dates an entry to before this day.
  created_on date NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX recurring_rules_active ON recurring_rules(created_on) WHERE active;

ALTER TABLE transactions ADD COLUMN recurring_rule_id text;
ALTER TABLE transactions ADD COLUMN recurring_period date
  CHECK (recurring_period IS NULL OR recurring_period = date_trunc('month', recurring_period)::date);
-- One entry per rule per month, whatever happens.
CREATE UNIQUE INDEX transactions_recurring_once ON transactions(recurring_rule_id, recurring_period)
  WHERE recurring_rule_id IS NOT NULL;
