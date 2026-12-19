-- Three roles: owner (everything), member (writes, no voids, no user management), viewer (read only).
-- Roles only: this file used to rewrite one deployment's own username, which a fresh install
-- never has.
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
    WHERE conrelid='users'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%role%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I',c); END IF;
END $$;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('owner','member','viewer'));


-- Audit rows must stay readable after an account is deleted, so they carry a label and their
-- user references become nullable instead of blocking the delete.
ALTER TABLE user_admin_events ADD COLUMN actor_label text;
ALTER TABLE user_admin_events ADD COLUMN target_label text;
UPDATE user_admin_events e SET actor_label=u.display_name FROM users u WHERE u.id=e.actor_id AND e.actor_label IS NULL;
UPDATE user_admin_events e SET target_label=u.display_name FROM users u WHERE u.id=e.target_id AND e.target_label IS NULL;

DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
    WHERE conrelid='user_admin_events'::regclass AND contype='f' AND pg_get_constraintdef(oid) LIKE '%actor_id%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE user_admin_events DROP CONSTRAINT %I',c); END IF;
  SELECT conname INTO c FROM pg_constraint
    WHERE conrelid='user_admin_events'::regclass AND contype='f' AND pg_get_constraintdef(oid) LIKE '%target_id%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE user_admin_events DROP CONSTRAINT %I',c); END IF;
  SELECT conname INTO c FROM pg_constraint
    WHERE conrelid='user_admin_events'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%action%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE user_admin_events DROP CONSTRAINT %I',c); END IF;
END $$;

ALTER TABLE user_admin_events ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE user_admin_events ALTER COLUMN target_id DROP NOT NULL;
ALTER TABLE user_admin_events ADD CONSTRAINT user_admin_events_actor_id_fkey
  FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE user_admin_events ADD CONSTRAINT user_admin_events_target_id_fkey
  FOREIGN KEY (target_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE user_admin_events ADD CONSTRAINT user_admin_events_action_check
  CHECK (action IN ('bootstrap','create','deactivate','reactivate','reset_password','delete'));
