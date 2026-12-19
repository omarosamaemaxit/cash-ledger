-- What other people record, told to the owner.
--
-- The entry itself is unchanged: it saves straight away, exactly as the person recorded it, and
-- the balances count it from that moment. This table is only the note the owner gets about it:
-- who recorded it, what it was, and whether he has opened it yet.
--
-- One row per entry somebody other than the owner wrote. The owner's own entries are not news to
-- him, and an entry the server posts from a recurring rule has no person behind it, so neither
-- writes a row here. The row keeps its own copy of the entry's facts, the way the audit tables
-- do, so a later edit or a deleted entry cannot rewrite what the owner was told.
CREATE TABLE notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action text NOT NULL CHECK (action IN ('add','edit')),
  -- The entry it is about. No foreign key, for the same reason the audit tables have none: the
  -- note outlives the entry it describes.
  transaction_id text NOT NULL,
  actor_id text REFERENCES users(id) ON DELETE SET NULL,
  actor_label text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('in','out')),
  amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 999999999999),
  account_name text NOT NULL,
  note text NOT NULL DEFAULT '',
  entry_date date NOT NULL,
  happened_at timestamptz NOT NULL,
  read_at timestamptz
);
-- The app asks for the unopened ones, and for how many there are, on every check.
CREATE INDEX notifications_unread ON notifications(id DESC) WHERE read_at IS NULL;
