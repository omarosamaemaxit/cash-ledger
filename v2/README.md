# Cash Ledger v2 on PostgreSQL

Clean start. No Google credentials, APIs or migration. This Compose project uses its own containers, network and volumes. It can be tested without changing the existing deployment. It starts with the four account names, blank opening balances, three new sign-in profiles, starter source labels, zero transactions and zero receipt files. No old PIN, session, transaction, receipt or opening balance is imported. Only PostgreSQL is the ledger.

## Run it on the server first, beside the existing app

Requirements: Docker Engine with Compose v2, Git access to the private repo, OpenSSL, and an HTTPS reverse proxy before exposing the app. Use a fresh checkout, not the current server directory. If your Docker setup needs `sudo`, use it consistently for Docker commands.

```sh
git clone --branch main --single-branch https://github.com/omarosamaemaxit/cash-ledger.git cash-ledger-v2
cd cash-ledger-v2
umask 077
cp -n v2/.env.example v2/.env
chmod 600 v2/.env
nano v2/.env
```

Fill the three new settings `V2_POSTGRES_ADMIN_PASSWORD`, `V2_DB_PASSWORD` and `V2_AUTH_PEPPER` with **three separate 64-character hex strings**. A new string can be made with `openssl rand -hex 32`; generate on the server and keep `.env` private. The app uses the non-superuser Postgres role; routine app and backup services do not receive the Postgres administrator password. Start with the default `V2_PORT=6100` and `V2_ENABLE_WRITES=false`.

```sh
docker compose --env-file v2/.env -f v2/compose.yml up -d --build
docker compose --env-file v2/.env -f v2/compose.yml ps
curl -fsS http://127.0.0.1:6100/readyz
```

Expected: `{"ok":true,"store":"postgres"}` (actual DB readiness). `/healthz` is only liveness. Postgres is not published on any host port. Port 6100 is published only on server loopback. The auto-migration checks its history on startup. Initial PostgreSQL passwords apply only when a volume is created; changing env strings later does not rotate an existing database role or PIN pepper.

## Enroll and test before switching

Generate a short-lived single-use enrollment code at the server console:

```sh
docker compose --env-file v2/.env -f v2/compose.yml exec api node v2/admin.mjs issue-enrollment omar
```

Omar is the first owner; `ahmed` and `member3` are unregistered members. Codes expire after 30 minutes and generating a new one invalidates the previous one. An enrolled user's PIN cannot be overwritten with this command. The PIN must be 8 to 12 digits, not obvious, sequential or repetitive. Never put a PIN or code in a shell argument, Git, a log, chat history or an email. Give a user's code to that person privately using an approved secure channel.

For Omar's first sign-in using the already installed native APK, activate from your server terminal (no password echo):

```sh
docker compose --env-file v2/.env -f v2/compose.yml exec api node v2/activate-local.mjs omar
```

For members enrolling later, an app built from this branch has **أول مرة؟ فعّل حسابك** on the v2 login screen. The user enters the one-time code and chooses their own PIN on the phone over HTTPS. For the existing APK before rebuilding, each new member can use the server terminal method with the matching account ID if they have a private, authorized server session. The old APK has no mobile activation button, but reads and writes are otherwise compatible after enrollment. Only the hashes, salts and one-time code digests live in Postgres; the new pepper is in `.env`.

Smoke test without replacing the old backend:

1. Confirm `/readyz` returns `store:postgres`, enroll Omar, and confirm login. For phone testing beside the old API, create a temporary HTTPS reverse-proxy hostname to `http://127.0.0.1:6100` and build the app against that HTTPS URL. `app/.env` uses `EXPO_PUBLIC_API_URL`; Android rebuild steps are in the root README. Alternatively, keep the old app pointed where it is and verify from the server until cutover.
2. Verify four accounts, blank opening balances, and no transactions. If testing writes, use a separate disposable v2 Compose project with **different** name and host port, or only enter actual balances and transactions after you decide to switch. Set `V2_ENABLE_WRITES=true` when ready and rerun Compose. It is not necessary for enrollment.
3. To keep the already installed APK's HTTPS URL, repoint the existing nginx upstream from port 6099 to 6100 only after v2 is ready. Test and reload nginx (`sudo nginx -t && sudo systemctl reload nginx`) and check `/readyz` through the HTTPS hostname. Sign in again with the new PIN. Keeping the same hostname avoids an APK update just to change its URL. The backend rejects old sessions automatically. Leave the old stack untouched until the owner confirms v2 works. Don't use both for real work.

Use nginx to terminate TLS, preserve only the trusted client IP in `X-Real-IP`, and never forward port 6100 directly from the internet. As documented for v1, for the app's per-client login limit set `V2_TRUSTED_PROXY_IPS` to the exact nginx peer address seen by the container, configure nginx to overwrite `X-Real-IP`, and apply an nginx edge limit. Without a trusted peer setting the API ignores that header and may use a shared proxy IP bucket. v2 preserves the per-account/global 15-minute limits (6/user, 24 global) in Postgres, the 12/client guard in process, and the privacy-safe logs. Do not turn on HTTP login to an internet address.

## API compatibility and intentional changes

The same routes, response shapes, cent units, four-account total, session lifetime, PIN hashing method and receipt JPEG rules as v1. New routes: `GET /readyz` and `POST /v1/auth/activate` (`account`, `code`, `pin`). No Sheets API, Apps Script, or Service Account is needed. Receipt bytes remain in the private v2 volume; Postgres stores ownership, order, size, checksum and the file reference. Voids mark an audit record with actor/time in Postgres and remove it from balances/list; the file is retained, but no longer served by the active receipt endpoint. An ID can never be reused after a void; a matching user retry returns `duplicate:true` and cannot restore the row. Blank opening amount writes are rejected; enter explicit zero when appropriate. Balances are integer-cent SQL aggregates, not Sheet formulas. Starter inbound sources are `تحويل`, `إيداع نقدي`, and `أخرى`; an operator can add options with `docker compose --env-file v2/.env -f v2/compose.yml exec api node v2/admin.mjs add-source 'اسم المصدر'` (do not put secrets in source labels).

## Daily backups and restore

The `backup` service is started by Compose and checks every minute, independent of traffic or the owner staying signed in. Default run is 02:00 UTC daily, with automatic retry/catch-up when the service is up after that day's scheduled time. It creates a dated directory with a `pg_dump` custom-format database backup, a receipt archive and SHA-256 checksums. Success is shown only after both outputs are written and atomically renamed. Failed temporary files are not counted as backups. Rotation removes completed dated directories older than the configured retention window (default 14 days). It does not modify receipts. Existing bytes are immutable; dumping first then archiving files means a backup can contain extra newer files but will not miss any file referenced in the database snapshot. Do not delete orphan or voided files by age; they may belong to an audit record, or might be needed for a prior backup.

```sh
docker compose --env-file v2/.env -f v2/compose.yml logs --tail=25 backup
docker compose --env-file v2/.env -f v2/compose.yml exec backup /ops/backup.sh once
docker compose --env-file v2/.env -f v2/compose.yml exec backup ls -lh /backups
```

The local volume is not a disaster recovery copy. Back up the completed backup directories off-host to encrypted storage and keep the v2 `.env` (especially the pepper) separately in secure storage. Do not expose `/backups`. Backup contents include the ledger, receipt images and PIN hashes. Never use `down --volumes` on the v2 project as part of normal updates or old-system retirement.

**Restore drill into a new isolated project, not the live database:** Copy `v2/.env` privately to `v2/.env.restore`, keep the same pepper, set `V2_PORT=16100`, and keep writes disabled. In a fresh recovery project, start only Postgres; starting the API before restore would create a schema and cause the restore guard to refuse the target. Replace the timestamp below with the backup directory you chose. Use the exact production backup volume (the default name is `cash-ledger-postgres_backups`).

```sh
docker compose -p cash-ledger-postgres-restore --env-file v2/.env.restore -f v2/compose.yml up -d --wait db
docker compose -p cash-ledger-postgres-restore --env-file v2/.env.restore -f v2/compose.yml --profile recovery run --rm --no-deps --volume cash-ledger-postgres_backups:/source-backups:ro restore /ops/restore.sh 20261218T020000Z --fresh-target
docker compose -p cash-ledger-postgres-restore --env-file v2/.env.restore -f v2/compose.yml up -d --build api
curl -fsS http://127.0.0.1:16100/readyz
```

Confirm the restored balances, count, latest transactions and sample receipt before pointing any proxy to it. The restore checks file hashes, refuses a nonempty target, restores the database in one transaction, and clears sessions, one-time activation codes and login counters so everyone signs in again. If it fails, keep production running and start over with a separate fresh restore target. When promoting a recovery instance explicitly provision a daily/off-host backup for that instance; the drill starts only its DB and API.

## Old system retirement, later and only after approval

See [retirement checklist](RETIRE-OLD.md). It is intentionally not part of setup. This v2 checkout never reads or mutates the old API, Apps Script deployment or Google Sheet.

## Test locally

From the root, `cd app && npm test && npx expo export --platform android` runs client tests and bundles Android. With Postgres 17, make an empty **dedicated** database, set the standard `PG*` connection variables, then `cd v2 && npm ci && LEDGER_V2_TEST_DB=yes npm test`. The integration tests deliberately refuse a database that already contains the ledger schema. The Compose image builds, reverse proxy, phone activation and backup schedule on the target host still require owner verification.
