-- Changing the role of an account that already exists, instead of deleting it and making a new one.
--
-- The change itself is one column on the users row: every request reads the role from there, so a
-- demoted person is refused their next write without a restart and without losing their session.
-- This migration only widens the audit trail: the action list gains 'change_role', and the row
-- keeps both sides of the change the way an entry's edit does, so the trail says what the role was
-- before and after and not only that somebody touched it.
ALTER TABLE user_admin_events ADD COLUMN IF NOT EXISTS detail_json jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
    WHERE conrelid='user_admin_events'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%action%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE user_admin_events DROP CONSTRAINT %I',c); END IF;
END $$;

ALTER TABLE user_admin_events ADD CONSTRAINT user_admin_events_action_check
  CHECK (action IN ('bootstrap','create','deactivate','reactivate','reset_password','delete','change_role'));
