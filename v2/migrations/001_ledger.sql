CREATE TABLE accounts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) > 0),
  display_order smallint NOT NULL UNIQUE CHECK (display_order >= 1),
  opening_cents bigint CHECK (opening_cents BETWEEN 0 AND 999999999999)
);
CREATE TABLE sources (
  name text PRIMARY KEY CHECK (length(btrim(name)) > 0),
  display_order integer NOT NULL UNIQUE CHECK (display_order >= 1)
);
CREATE TABLE users (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9]{1,12}$'),
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 80),
  login_label text NOT NULL CHECK (length(btrim(login_label)) BETWEEN 1 AND 80),
  display_order smallint NOT NULL UNIQUE CHECK (display_order >= 1),
  role text NOT NULL CHECK (role IN ('owner','member')),
  active boolean NOT NULL DEFAULT true,
  pin_hash text,
  pin_salt text,
  CHECK ((pin_hash IS NULL AND pin_salt IS NULL) OR
         (pin_hash IS NOT NULL AND pin_salt IS NOT NULL AND pin_hash ~ '^[a-f0-9]{64}$' AND pin_salt ~ '^[A-Za-z0-9_]{64}$'))
);
CREATE TABLE sessions (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL
);
CREATE TABLE enrollment (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL CHECK (code_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL
);
CREATE TABLE login_counters (
  bucket text PRIMARY KEY,
  attempts integer NOT NULL CHECK (attempts >= 0),
  until_at timestamptz NOT NULL
);
CREATE TABLE transactions (
  sequence_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  id text PRIMARY KEY CHECK (id ~ '^[0-9a-f-]{32,36}$'),
  booking_date date NOT NULL CHECK (booking_date BETWEEN DATE '1900-03-01' AND DATE '2199-12-31'),
  kind text NOT NULL CHECK (kind IN ('in','out')),
  amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 999999999999),
  account_id bigint NOT NULL REFERENCES accounts(id),
  source_name text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  recorded_by text NOT NULL,
  recorded_user_id text REFERENCES users(id),
  recorded_at timestamptz NOT NULL,
  voided_by text,
  voided_user_id text REFERENCES users(id),
  voided_at timestamptz,
  CHECK ((voided_at IS NULL AND voided_by IS NULL AND voided_user_id IS NULL) OR
         (voided_at IS NOT NULL AND voided_by IS NOT NULL))
);
CREATE INDEX transactions_active_account ON transactions(account_id) WHERE voided_at IS NULL;
CREATE TABLE receipts (
  transaction_id text NOT NULL REFERENCES transactions(id),
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 3),
  storage_id text NOT NULL UNIQUE CHECK (storage_id ~ '^[a-f0-9]{48}$'),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 4 AND 4194304),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  mime_type text NOT NULL DEFAULT 'image/jpeg' CHECK (mime_type = 'image/jpeg'),
  PRIMARY KEY (transaction_id,position)
);
