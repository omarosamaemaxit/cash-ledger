#!/bin/sh
set -eu
umask 077
backups=${BACKUP_DIR:-/backups}
receipts=${RECEIPT_DIR:-/data/receipts}
retention=${BACKUP_RETENTION_DAYS:-14}
hour=${BACKUP_HOUR_UTC:-02}
case "$hour" in [01][0-9]|2[0-3]) ;; *) echo 'BACKUP_HOUR_UTC must be 00 to 23' >&2; exit 2;; esac
case "$retention" in ''|*[!0-9]*) echo 'BACKUP_RETENTION_DAYS must be 1 to 365' >&2; exit 2;; esac
[ "$retention" -ge 1 ] && [ "$retention" -le 365 ] || exit 2

run_backup() (
  set -eu
  exec 9>"$backups/.backup-lock"
  flock -n 9 || { echo 'Backup already running.'; exit 1; }
  stamp=$(date -u '+%Y%m%dT%H%M%SZ')
  [ ! -d "$backups/$stamp" ] || exit 0
  work=$(mktemp -d "$backups/.pending.XXXXXXXX")
  trap 'rm -rf -- "$work"' EXIT
  trap 'exit 1' INT TERM
  pg_dump --no-password --format=custom --no-owner --no-acl --file="$work/ledger-$stamp.dump"
  # Dump first, then archive immutable bytes; the archive may safely contain files newer than the SQL snapshot.
  tar --exclude='*.tmp' -czf "$work/receipts-$stamp.tar.gz" -C "$receipts" .
  (cd "$work" && sha256sum "ledger-$stamp.dump" "receipts-$stamp.tar.gz" > SHA256SUMS)
  mv -- "$work" "$backups/$stamp"
  find "$backups" -mindepth 1 -maxdepth 1 -type d -name '20??????T??????Z' -mtime +"$((retention-1))" -exec rm -rf -- {} +
  echo "Backup complete: $stamp"
)

case "${1:-schedule}" in
  once) run_backup;;
  schedule)
    echo "Daily backup due at $hour:00 UTC; retaining $retention days locally."
    # Check once a minute. After a missed run, catch up as soon as the service is back and today's window is due.
    while :; do
      current=$(date -u '+%H'); day=$(date -u '+%Y%m%d')
      if [ "${current#0}" -ge "${hour#0}" ]; then
        set -- "$backups"/"$day"T??????Z
        if [ ! -d "$1" ]; then run_backup || echo 'Backup failed; scheduler will retry.' >&2; fi
      fi
      sleep 60 & wait "$!"
    done;;
  *) echo 'Usage: backup.sh once|schedule' >&2; exit 2;;
esac
