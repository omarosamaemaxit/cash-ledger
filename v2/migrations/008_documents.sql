-- A PDF document on an entry, next to its photos.
--
-- The entry keeps the file the person attached, and the API renders its pages to JPEG when it
-- arrives, so the app reads it with the same image path the photos already use. The pages are
-- stored beside the original rather than re-rendered on every read: a document never changes once
-- it is attached, and a phone with no patience should not wait for a renderer.
--
-- One document per entry. Replacing it is an update, not a second row, so "the document on this
-- entry" is never ambiguous.
CREATE TABLE entry_documents (
  -- The document belongs to the entry: deleting the entry for good takes it with it.
  transaction_id text PRIMARY KEY REFERENCES transactions(id) ON DELETE CASCADE,
  -- The original PDF, exactly as it was attached, so it can still be shared or printed.
  storage_id text NOT NULL UNIQUE CHECK (storage_id ~ '^[a-f0-9]{48}$'),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 8 AND 10485760),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  mime_type text NOT NULL DEFAULT 'application/pdf' CHECK (mime_type = 'application/pdf'),
  file_name text NOT NULL DEFAULT '' CHECK (length(file_name) <= 120),
  -- What the file holds, and how much of it was rendered for reading in the app.
  page_count integer NOT NULL DEFAULT 0 CHECK (page_count >= 0),
  rendered_pages integer NOT NULL DEFAULT 0 CHECK (rendered_pages >= 0),
  uploaded_by text NOT NULL DEFAULT '',
  uploaded_user_id text REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL
);
CREATE TABLE document_pages (
  transaction_id text NOT NULL REFERENCES entry_documents(transaction_id) ON DELETE CASCADE,
  page smallint NOT NULL CHECK (page BETWEEN 1 AND 200),
  storage_id text NOT NULL UNIQUE CHECK (storage_id ~ '^[a-f0-9]{48}$'),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 4 AND 4194304),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (transaction_id, page)
);

-- The audit trail learns the two document actions. It keeps its own copy of what changed, so the
-- constraint is widened rather than replaced with a narrower list.
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
    WHERE conrelid='transaction_edits'::regclass AND contype='c'
      AND pg_get_constraintdef(oid) LIKE '%action%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE transaction_edits DROP CONSTRAINT %I',c); END IF;
END $$;
ALTER TABLE transaction_edits ADD CONSTRAINT transaction_edits_action_check
  CHECK (action IN ('edit','receipt_add','receipt_remove','document_attach','document_replace','document_remove'));
