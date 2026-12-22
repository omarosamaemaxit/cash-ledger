-- Everybody hears what somebody else recorded, not only the owner.
--
-- 010 wrote one note per entry and kept them all for the owner: the app read them through an
-- owner-only endpoint. That is the wrong shape for a team: a member wants to know what the owner
-- and the other members recorded too, and the owner's own entries are news to everybody else.
--
-- So the note now names the person it is for. One row per entry per person who did not record it,
-- written at the moment the entry is saved. The owner's entries now produce rows as well; a
-- person's own entries still produce none for them.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS recipient_id text REFERENCES users(id) ON DELETE CASCADE;

-- Rows written before this migration were the owner's, by construction.
UPDATE notifications SET recipient_id = (SELECT id FROM users WHERE role = 'owner' ORDER BY display_order, username LIMIT 1)
  WHERE recipient_id IS NULL;

ALTER TABLE notifications ALTER COLUMN recipient_id SET NOT NULL;

-- Every read is now "my notes": unopened count and the newest hundred for one person.
DROP INDEX IF EXISTS notifications_unread;
CREATE INDEX notifications_recipient_unread ON notifications (recipient_id, id DESC) WHERE read_at IS NULL;
CREATE INDEX notifications_recipient ON notifications (recipient_id, id DESC);
