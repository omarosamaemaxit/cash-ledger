#!/bin/sh
set -eu
umask 077
stamp=${1:-}
case "$stamp" in 20[0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z) ;; *) echo 'Specify a backup directory name, e.g. 20261218T020000Z' >&2; exit 2;; esac
[ "${2:-}" = '--fresh-target' ] || { echo 'Restore requires --fresh-target, into a new stopped project' >&2; exit 2; }
source_dir=${SOURCE_BACKUPS:-/source-backups}/$stamp
receipts=${RECEIPT_DIR:-/data/receipts}
[ "$(psql -X -At -v ON_ERROR_STOP=1 -c "SELECT to_regnamespace('ledger') IS NULL")" = t ] || { echo 'Target ledger schema already exists. Refusing restore.' >&2; exit 2; }
mkdir -p -- "$receipts"
[ -z "$(find "$receipts" -mindepth 1 -maxdepth 1 -print -quit)" ] || { echo 'Target receipt directory is not empty.' >&2; exit 2; }
(cd "$source_dir" && sha256sum -c SHA256SUMS)
tar --no-same-owner --no-same-permissions -xzf "$source_dir/receipts-$stamp.tar.gz" -C "$receipts"
pg_restore --no-password --no-owner --no-acl --exit-on-error --single-transaction --dbname="$PGDATABASE" "$source_dir/ledger-$stamp.dump"
psql -X -v ON_ERROR_STOP=1 <<'SQL'
TRUNCATE ledger.sessions, ledger.login_counters;
DO $$ BEGIN
  IF to_regclass('ledger.enrollment') IS NOT NULL THEN EXECUTE 'TRUNCATE ledger.enrollment'; END IF;
END $$;
SQL
echo "Restored $stamp; all users must sign in again."
