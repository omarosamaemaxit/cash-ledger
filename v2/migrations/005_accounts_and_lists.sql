-- The owner can now add and remove accounts and both option lists from the app, and can really
-- delete an entry or an account instead of only voiding it. Nothing is archived: he said the
-- data so far is testing. Everything a delete would drop is counted and shown before it happens,
-- and each account change leaves one audit row with the name, because the account row itself
-- is gone afterwards.

-- 1. One option list per direction. The same label may exist in both lists.
ALTER TABLE sources ADD COLUMN kind text NOT NULL DEFAULT 'in';
ALTER TABLE sources ADD CONSTRAINT sources_kind_check CHECK (kind IN ('in','out'));
-- The audit row keeps its own copy of the label and the list it belonged to, so a label can be
-- removed from a list without the history blocking it. Its foreign key goes first, because it
-- is what holds the old primary key in place.
ALTER TABLE source_admin_events DROP CONSTRAINT source_admin_events_source_name_fkey;
ALTER TABLE source_admin_events DROP CONSTRAINT source_admin_events_pkey;
ALTER TABLE source_admin_events ADD COLUMN id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY;
ALTER TABLE source_admin_events ADD COLUMN kind text NOT NULL DEFAULT 'in';
ALTER TABLE source_admin_events ADD CONSTRAINT source_admin_events_kind_check CHECK (kind IN ('in','out'));
ALTER TABLE sources DROP CONSTRAINT sources_pkey;
ALTER TABLE sources ADD PRIMARY KEY (name,kind);
ALTER TABLE sources DROP CONSTRAINT sources_display_order_key;
ALTER TABLE sources ADD CONSTRAINT sources_kind_order_key UNIQUE (kind,display_order);

-- 2. Start the expense list with the labels he already wrote on his own expenses, so the picker
-- opens with his words instead of nothing.
DO $$
DECLARE label text; n smallint := 0;
BEGIN
  FOR label IN
    SELECT btrim(note) FROM transactions
    WHERE kind='out' AND btrim(note) <> ''
    GROUP BY btrim(note) ORDER BY count(*) DESC, min(recorded_at) LIMIT 8
  LOOP
    n := n + 1;
    INSERT INTO sources(name,kind,display_order) VALUES (left(label,100),'out',n)
    ON CONFLICT DO NOTHING;
  END LOOP;
END $$;

-- 3. Account changes are audited by name, because a deleted account has no row left to point at.
CREATE TABLE account_admin_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action text NOT NULL CHECK (action IN ('create','delete')),
  account_name text NOT NULL CHECK (length(btrim(account_name)) > 0),
  opening_cents bigint,
  entries_removed integer,
  actor_id text REFERENCES users(id) ON DELETE SET NULL,
  actor_label text,
  happened_at timestamptz NOT NULL
);
