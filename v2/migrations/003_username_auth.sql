-- Keep retired user IDs and display names as audit references, never their old credentials.
TRUNCATE sessions, login_counters;
DROP TABLE enrollment;
UPDATE users SET active=false;
DO $$
DECLARE old_check text;
BEGIN
  SELECT conname INTO old_check FROM pg_constraint
    WHERE conrelid='users'::regclass AND contype='c'
      AND pg_get_constraintdef(oid) LIKE '%pin_hash%';
  IF old_check IS NOT NULL THEN EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I',old_check); END IF;
END $$;
ALTER TABLE users DROP COLUMN pin_hash, DROP COLUMN pin_salt, DROP COLUMN login_label;
ALTER TABLE users DROP CONSTRAINT users_id_check;
ALTER TABLE users ADD CONSTRAINT users_id_check CHECK (id ~ '^[a-z0-9]{1,24}$');
ALTER TABLE users ADD COLUMN username text UNIQUE CHECK (username IS NULL OR username ~ '^[a-z][a-z0-9._-]{2,31}$');
ALTER TABLE users ADD COLUMN password_hash text;
ALTER TABLE users ADD CONSTRAINT active_user_has_credentials CHECK (NOT active OR (username IS NOT NULL AND password_hash IS NOT NULL));
ALTER TABLE users ADD CONSTRAINT credential_pair CHECK ((username IS NULL)=(password_hash IS NULL));
CREATE TABLE user_admin_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action text NOT NULL CHECK (action IN ('bootstrap','create','deactivate','reset_password')),
  actor_id text NOT NULL REFERENCES users(id),
  target_id text NOT NULL REFERENCES users(id),
  happened_at timestamptz NOT NULL
);
CREATE TABLE account_opening_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES accounts(id),
  previous_cents bigint,
  new_cents bigint NOT NULL CHECK (new_cents BETWEEN 0 AND 999999999999),
  actor_id text NOT NULL REFERENCES users(id),
  happened_at timestamptz NOT NULL
);
CREATE TABLE source_admin_events (
  source_name text PRIMARY KEY REFERENCES sources(name),
  actor_id text NOT NULL REFERENCES users(id),
  happened_at timestamptz NOT NULL
);
