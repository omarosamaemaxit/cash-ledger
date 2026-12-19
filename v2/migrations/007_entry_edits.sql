-- Editing a recorded entry, and adding or removing its document afterwards.
--
-- Two things the ledger must not lose:
--   * every change says who made it and when, and what the entry said before and after. That is
--     what makes an edited balance still worth trusting, so the row keeps its own copy of both
--     sides of the change rather than pointing at values that are already gone.
--   * the history outlives the entry. A real delete of an entry (or of its account) removes the
--     entry; the audit rows stay, the way an account's audit row keeps its name after the account
--     is gone. That is why transaction_id carries no foreign key.
CREATE TABLE transaction_edits (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transaction_id text NOT NULL,
  action text NOT NULL CHECK (action IN ('edit','receipt_add','receipt_remove')),
  -- A deleted user leaves their name behind, exactly like the other audit tables.
  actor_id text REFERENCES users(id) ON DELETE SET NULL,
  actor_label text NOT NULL DEFAULT '',
  before_json jsonb NOT NULL,
  after_json jsonb NOT NULL,
  happened_at timestamptz NOT NULL
);
CREATE INDEX transaction_edits_entry ON transaction_edits(transaction_id, id);

-- The list says at a glance that an entry was changed after it was recorded, and by whom.
ALTER TABLE transactions ADD COLUMN edited_by text;
ALTER TABLE transactions ADD COLUMN edited_user_id text REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE transactions ADD COLUMN edited_at timestamptz;
