-- A session per sign-in, not one per person.
--
-- Until now a person held exactly one session row, so signing in somewhere new ended the session
-- everywhere else. The web app runs in a browser beside the phone, and both have to be signed in
-- at the same time, so each row now carries its own id and a person may hold several.
--
-- The token a client holds keeps its shape (`user.secret`): the secret is matched against every
-- live row that person has. Rows that already exist are kept exactly as they are, so the phone
-- that is signed in when this runs stays signed in.
ALTER TABLE sessions DROP CONSTRAINT sessions_pkey;
ALTER TABLE sessions ADD COLUMN id text;
UPDATE sessions SET id = 's-' || substr(token_hash, 1, 24);
ALTER TABLE sessions ALTER COLUMN id SET NOT NULL;
ALTER TABLE sessions ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);
ALTER TABLE sessions ADD CONSTRAINT sessions_id_check CHECK (id ~ '^[a-z0-9-]{3,40}$');
CREATE INDEX sessions_user_id ON sessions(user_id);
