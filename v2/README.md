# Cash Ledger v2 on PostgreSQL

Clean start. No Google credentials, APIs or migration. This Compose project uses its own containers, network and volumes. It can be tested without changing the existing deployment. It starts with nothing at all: no accounts, no source labels, no users, no transactions and no receipt files. No external data is imported, and the migrations carry no sample rows. Only PostgreSQL is the ledger.

The first owner is created from the app: on a server with no owner, the app's first run asks for the display name, the username and a password instead of showing a sign-in form. The console command `admin.mjs bootstrap-owner` still exists for a setup with no phone at hand; both refuse to create a second owner.

## Brand-new server, from an empty database

Nothing is seeded, so this is the whole path for a fresh host.

```sh
git clone --branch main --single-branch https://github.com/omarosamaemaxit/cash-ledger.git cash-ledger
cd cash-ledger
umask 077
cp -n v2/.env.example v2/.env
chmod 600 v2/.env
nano v2/.env          # fill V2_POSTGRES_ADMIN_PASSWORD and V2_DB_PASSWORD, two different strings
openssl rand -hex 32  # one of these per password
docker compose --env-file v2/.env -f v2/compose.yml up -d --build
curl -fsS http://127.0.0.1:6100/readyz
```

Expected: `{"ok":true,"store":"postgres"}`. The database itself is created by the `db` service on its first start (`v2/ops/init-db.sh`), and the API applies every migration on startup inside one transaction. There is no separate migration command and no seed step. The new database holds no accounts, no sources, no users and no transactions.

### The first owner

Either from the app: install the APK, type this server's HTTPS address, and the app opens on **أول مستخدم** (First user) instead of a sign-in form. Fill the display name, the username and the password twice, and the app creates that owner and signs in.

Or from the server, when no phone is at hand:

```sh
docker compose --env-file v2/.env -f v2/compose.yml exec api node v2/admin.mjs bootstrap-owner admin 'المالك'
```

Both routes refuse the moment an active owner exists. `GET /v1/auth/bootstrap` answers `{"ok":true,"needsOwner":true}` while a server has no owner and `false` afterwards, which is how the app knows which screen to show. The ledger is still empty after this: the owner adds an account and a money-in source from the app's Settings before recording anything.

What the host fills in: the two database passwords in `v2/.env`, the HTTPS hostname and `V2_TRUSTED_PROXY_IPS` at the reverse proxy, `V2_ENABLE_WRITES=true` when entries should be accepted, and the first owner's username and display name. The owner's password is typed by whoever creates the owner, never passed as a command argument.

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

Fill `V2_POSTGRES_ADMIN_PASSWORD` and `V2_DB_PASSWORD` with **two separate strong strings**. `openssl rand -hex 32` works; generate on the server and keep `.env` private. The app uses the non-superuser Postgres role; routine app and backup services do not receive the Postgres administrator password. Start with the default `V2_PORT=6100` and `V2_ENABLE_WRITES=false`.

```sh
docker compose --env-file v2/.env -f v2/compose.yml up -d --build
docker compose --env-file v2/.env -f v2/compose.yml ps
curl -fsS http://127.0.0.1:6100/readyz
```

Expected: `{"ok":true,"store":"postgres"}` (actual DB readiness). `/healthz` is only liveness. Postgres is not published on any host port. Port 6100 is published only on server loopback. The auto-migration checks its history on startup. Initial PostgreSQL passwords apply only when a volume is created; changing env strings later does not rotate an existing database role.

## Existing PostgreSQL installation: back up, upgrade, then create the owner

The username/password release replaces PIN enrollment. On upgrade, it removes the old credential fields, revokes all old sessions, and retires the old sign-in identities. It preserves account balances, transactions, void audit actors and receipt references. Do not delete volumes or rotate the database passwords. Plan the mobile app update first: the earlier APK uses a different login API and cannot sign in after migration.

Run this in the existing v2 checkout. Confirm the backup command reports `Backup complete` before continuing. If the backup service is down, fix it before upgrading. Before upgrade, keep ledger writes disabled for the maintenance window; set `V2_ENABLE_WRITES=false` in `v2/.env` if needed. The `sed` command removes only the obsolete shared-secret setting.

```sh
docker compose --env-file v2/.env -f v2/compose.yml exec backup /ops/backup.sh once
git pull --ff-only
sed -i '/^[[:space:]]*V2_AUTH_PEPPER[[:space:]]*=/d' v2/.env
chmod 600 v2/.env
docker compose --env-file v2/.env -f v2/compose.yml up -d --build --no-deps api backup
curl -fsS http://127.0.0.1:6100/readyz
docker compose --env-file v2/.env -f v2/compose.yml exec api node v2/admin.mjs bootstrap-owner admin 'المالك'
```

The API applies migration 003 in a transaction on startup. Do not roll the image back against an upgraded database; an emergency rollback uses the pre-upgrade backup restored into a separate fresh project. The owner command prompts twice, with echo off. The username (`admin` above) and display name are examples and can be changed; on a brand-new server the app creates the owner instead, as the section above describes. No password goes into shell arguments or logs. This bootstrap command refuses to create a second initial owner when an active owner exists. For a fresh install, after readiness, run only the final owner command. Re-run the readiness check after startup if it returns connection refused while Compose is still starting.

Sign in with the new username/password on the updated app. Only owners see **المستخدمون** in the app. Owners can create users (member or owner), deactivate other accounts, and reset other active accounts' passwords; deactivation and reset revoke their sessions. Owners cannot deactivate or reset themselves from this screen. An existing account's role changes in place from the same list (**تعديل الصلاحية**): owner, member or viewer, enforced by the server and applied to that person's next request without ending their session. The last owner cannot be demoted, by someone else or by themselves; create a second owner first. Every change writes one `user_admin_events` row with the actor, the account, the time and the role before and after. To change your own password, or any account's, run `docker compose --env-file v2/.env -f v2/compose.yml exec api node v2/admin.mjs set-password omar` from the server: it prompts twice with echo off, applies the same password rules, signs that account out everywhere and clears its login lockout. An inactive username remains reserved for audit. Account creation and password reset are trusted owner actions. Share any initial or replacement password by an approved secure channel, never in chat history or a URL. Owners can add a source from the server with `docker compose --env-file v2/.env -f v2/compose.yml exec api node v2/admin.mjs add-source omar 'اسم المصدر'` (use their own active owner username).

Username rules: 3–32 ASCII characters; start with a letter; after that use letters, numbers, `.`, `_`, or `-`. Case is ignored. Password rules: 8–128 characters; a long passphrase is fine, spaces allowed, common and obviously weak choices refused, no required symbols or periodic rotation. PostgreSQL stores only a salted scrypt hash. The account password is never saved by the app. On supported devices, the user may choose biometric quick unlock; the short-lived bearer token is then stored behind the phone's biometric protection and the app verifies the session on unlock. No biometric data or local unlock secret is sent to the API. Sessions still expire after eight hours; since 2.5.0 each sign-in holds its own session, so the phone and a browser are signed in at the same time and signing out of one leaves the other alone.

## Accounts, both entry lists and real deletes (mobile 1.6.0)

The owner now changes the ledger's lists from the app instead of the console: accounts, the sources money comes in as, and the reasons money goes out for. A new account is created with its opening balance. An entry can be deleted for good as well as voided, and deleting an account takes its entries with it; the app states the number of entries before either delete, and the server only accepts both from an owner. Nothing is archived, which is what the owner asked for while the data is still test data. Each account change leaves one `account_admin_events` row with the name, the opening balance and how many entries were removed, because the account row itself is gone afterwards.

Upgrade an existing deployment the same way, with a backup first. Migration 005 runs on startup inside a transaction: it adds a direction to the option lists, keeps every existing entry and audit row, and seeds the expense list from the notes already written on existing expenses (up to eight, most used first). Ledger writes can stay enabled; the migration only widens keys.

```sh
docker compose --env-file v2/.env -f v2/compose.yml exec backup /ops/backup.sh once
git pull --ff-only
docker compose --env-file v2/.env -f v2/compose.yml up -d --build --no-deps api backup
curl -fsS http://127.0.0.1:6100/readyz
```

The 1.6.0 app needs this server. Against an older API the accounts and lists screens answer with a message that the server has to be updated first; recording entries, the offline queue and the rest keep working.

## Recurring entries, the monthly chart and a PDF statement (mobile 1.9.0)

The owner writes a rule in the app: amount, account, reason, and the day of the month. The API posts
it on that day from inside the `api` container, so a rule posts while his phone is off — no cron
entry, no extra service. Migration 006 adds `recurring_rules` and two columns on `transactions`
(`recurring_rule_id`, `recurring_period`) with a unique index on the pair, so one rule can post at
most one entry per month whatever happens to the process.

What the poster does with the awkward cases:

- **A rule written after its day.** It starts next month. A rule never back-dates an entry to before
  the day it was written.
- **A month with no such day.** The 31st in February posts on the 28th (29th in a leap year).
- **A closed month.** A late pass writes only into this month and the one before it. Anything older
  is counted in `missed_months` on the rule and shown in the app, rather than quietly changing a
  month he has already read.
- **A deleted account.** The rule's foreign key clears itself, the rule switches itself off with
  `paused_reason='account_deleted'`, and the app says why. Switching it back on is refused until an
  account exists again.
- **Writes disabled.** With `V2_ENABLE_WRITES=false` the ledger is closed: rules wait for the next
  pass instead of posting into it.

Rules are the owner's, like accounts and the two lists; a member or a viewer can read them and cannot
change them. Deleting a rule keeps the entries it already posted, marked as recurring.

The chart and the PDF statement are computed on the phone from what the API already returns, so they
add nothing to the server.

Upgrade an existing deployment the same way, with a backup first. Migration 006 runs on startup inside
a transaction and only adds tables, columns and an index.

```sh
docker compose --env-file v2/.env -f v2/compose.yml exec backup /ops/backup.sh once
git pull --ff-only
docker compose --env-file v2/.env -f v2/compose.yml up -d --build --no-deps api backup
curl -fsS http://127.0.0.1:6100/readyz
```

The 1.9.0 app needs this server for the recurring screen. Against an older API that screen says the
server has to be updated first; the statement, the chart, the filters and the offline queue keep
working, because the app treats the missing route as "no rules yet" rather than a failed sync.

## Editing a recorded entry and its document (mobile 2.3.0)

An entry stays editable after it is saved, and its photos can arrive long after it was recorded.
Migration 007 adds `transaction_edits` (one row per change: actor, time, and both sides of the
change), plus `edited_by`, `edited_user_id` and `edited_at` on `transactions` for the list.

The routes, all of them owner and member, never a viewer (`ROLE_READ_ONLY`):

- `PATCH /v1/transactions/:id` with any of `kind`, `cents`, `date`, `account`, `source`, `note`.
  Only what is sent changes. The same list rules as a new entry apply; a voided entry answers
  `ENTRY_VOIDED`, and an entry holding photos cannot become money in (`ENTRY_HAS_RECEIPTS`).
- `POST /v1/transactions/:id/receipts` with `images` (1 to 4 JPEG base64), appended in order;
  `TOO_MANY_RECEIPTS` past four, `ENTRY_TAKES_NO_RECEIPTS` on money in.
- `DELETE /v1/transactions/:id/receipts/:position` takes one photo off and closes the gap, so the
  positions stay 0..count-1. The file itself is removed after the commit.

Upgrade an existing deployment with a backup first. Migration 007 only adds a table, an index and
three columns; every entry, receipt and actor is kept.

```sh
docker compose --env-file v2/.env -f v2/compose.yml exec backup /ops/backup.sh once
git pull --ff-only
docker compose --env-file v2/.env -f v2/compose.yml up -d --build --no-deps api backup
curl -fsS http://127.0.0.1:6100/readyz
```

On a server deployed minutes earlier on 2.2.0, with nothing recorded on it yet, the backup line can
be skipped and the other three are the whole update. The app from the same release is what shows the
edit screen; an older app keeps working and simply has no edit button.

## A PDF document on an entry (mobile 2.4.0)

An entry can carry one PDF beside its photos, up to 10 MB. Migration 008 adds `entry_documents`
(the original file, its name, its page count) and `document_pages` (the rendered pages), and widens
the `transaction_edits` action list.

- `PUT /v1/transactions/:id/document` with `name` and `data` (base64 PDF). The file is checked for
  the `%PDF-` header and the size, rendered to pages, and stored; attaching again replaces it.
  `INVALID_DOCUMENT` for anything that is not a PDF, `ENTRY_TAKES_NO_RECEIPTS` on money in,
  `ENTRY_VOIDED` on a voided entry.
- `GET /v1/transactions/:id/document` returns the original as `application/pdf`.
- `GET /v1/transactions/:id/document/pages/:n` returns one rendered page as `image/jpeg`.
- `DELETE /v1/transactions/:id/document` takes it off, file and pages included.

Rendering uses `mupdf` (MuPDF as WebAssembly, added to `v2/package.json`), so the API image needs
no extra system packages. The first 30 pages are rendered; the whole file is stored and served.
Owner and member attach and remove, a viewer is refused, and every change is audited.

Upgrade an existing deployment with a backup first. Migration 008 only adds two tables and widens a
constraint; every entry, photo, document and actor is kept.

```sh
docker compose --env-file v2/.env -f v2/compose.yml exec backup /ops/backup.sh once
git pull --ff-only
docker compose --env-file v2/.env -f v2/compose.yml up -d --build --no-deps api backup
curl -fsS http://127.0.0.1:6100/readyz
```

The image rebuild is what installs the renderer; on a server deployed minutes earlier with nothing
recorded yet, the backup line can be skipped and the other three are the whole update.

## What other people record, told to the owner (mobile 2.7.0)

An entry a member records is still saved immediately, exactly as before: no approval step, and the
balances count it from that moment. What is new is that the owner hears about it. Migration 010 adds
`notifications`, one row per entry somebody other than the owner wrote.

- `GET /v1/notifications` (owner only) returns the newest 100 notes and `unread`, the number he has
  not opened. Each item carries who recorded it (`actor`), whether it was recorded or changed
  (`action`), the direction and the amount, the account, the note on the entry, and the entry's id.
- `POST /v1/notifications/read` with `{"ids":[1,2]}` marks those; an empty body marks every unopened
  note. It answers the remaining `unread`.
- A member's new entry, a member's edit that actually changed something, and a member's
  reconciliation each write one note. The owner's own work writes none, a save that changed nothing
  writes none, and an entry the server posts from a recurring rule has nobody behind it, so it
  writes none either. A viewer cannot write at all.
- The note keeps its own copy of what the entry said, the way the audit rows do: editing that entry
  afterwards, or deleting it, does not rewrite what the owner was told.
- Nothing is pushed. The app asks for the list while it is open and shows the unopened count; a
  closed phone receives nothing.

Upgrade with a backup first. Migration 010 only adds one table and its index; every entry, user and
audit row is kept.

```sh
docker compose --env-file v2/.env -f v2/compose.yml exec backup /ops/backup.sh once
git pull --ff-only
docker compose --env-file v2/.env -f v2/compose.yml up -d --build --no-deps api backup
curl -fsS http://127.0.0.1:6100/readyz
```

## Test, then switch

1. Verify `/readyz` locally, create the owner, then verify the app can sign in on HTTPS. A new installation starts with no accounts, no sources and no transactions, so the first thing to do after creating the owner is add one account and one money-in source from the app's Settings. To try writes, use a separate disposable Compose project with a different name and host port, or only enter real data after the decision to switch.
2. Keep `V2_ENABLE_WRITES=false` during read-only testing. When ready for actual ledger writing, set `V2_ENABLE_WRITES=true` and run `docker compose --env-file v2/.env -f v2/compose.yml up -d --no-deps api`. User management is separate and works even while ledger writes are disabled.
3. Point the intended nginx HTTPS hostname at `http://127.0.0.1:6100`. Run `sudo nginx -t && sudo systemctl reload nginx`, then check `https://<your-host>/readyz` from outside the server. In `app/.env`, set `EXPO_PUBLIC_API_URL` to the intended HTTPS host before building the app. Leave any old separate service untouched until the owner confirms v2 is working. Never write real data to both systems.

Use nginx to terminate TLS. Restrict direct access to port 6100. Set `V2_TRUSTED_PROXY_IPS` to nginx's exact socket peer address as seen by the API, and have nginx overwrite `X-Real-IP` with the actual client address. Never trust forwarded headers from arbitrary clients. Login uses 5 attempts per normalized username over 15 minutes in Postgres and 10 requests per IPv4/IPv6 /64 per 15 minutes in process. Unknown usernames share a bounded counter; users do not share one global lockout. Success clears only the username counter. HTTP 429 includes `Retry-After`; failures are logged with a capped pseudonymous source tag, not usernames or passwords. Request limits elsewhere are unchanged. Wrong usernames and passwords use the same generic rejection.

## The privacy page

`GET /privacy` on the API serves the policy page the store listing points at. Its contact address
comes from `PRIVACY_CONTACT` in `v2/.env` (passed to the `api` container by Compose), so each host
puts their own. Left empty, the page carries no address at all and tells the reader to go through
their system administrator; nothing is baked into the repository. Changing it needs no migration:
set the value and run `docker compose --env-file v2/.env -f v2/compose.yml up -d --no-deps api`.

## API contracts and audit

Ledger routes, cent units, receipt JPEG rules and response shapes are unchanged, and each transaction row now also carries `editedBy`, `editedAt` and `document` (name, pages, rendered pages, size, or null). Editing: `PATCH /v1/transactions/:id`, `POST /v1/transactions/:id/receipts`, `DELETE /v1/transactions/:id/receipts/:position` (owner and member). Login now expects `POST /v1/auth/login` body `{ "username": "omar", "password": "…" }`, not a device credential. The options/activation routes are retired. Owner-only management: `GET /v1/admin/users`, `POST /v1/admin/users` with `username`, `name`, `password`, optional `role` (default member), `POST /v1/admin/users/:id/deactivate`, `PUT /v1/admin/users/:id/password` with `password`, `PATCH /v1/admin/users/:id/role` with `role` (`owner`, `member` or `viewer`; answers `LAST_OWNER` when it would leave the server without an owner, and changes nothing when the role is already that one). `GET /v1/accounts` also returns `outSources` beside `sources`, and each account's `entries` count. Owner-only additions: `POST /v1/accounts` with `name` and `opening`, `DELETE /v1/accounts/:name`, `POST /v1/categories` with `kind` (`in` or `out`) and `name`, `DELETE /v1/categories/:kind/:name`, and `DELETE /v1/transactions/:id`. Recurring rules: `GET /v1/recurring` for anyone signed in, and owner-only `POST /v1/recurring` with `id`, `kind`, `cents`, `account`, `source`, `note` and `day`, `PATCH /v1/recurring/:id` with `active`, and `DELETE /v1/recurring/:id`. Each transaction row now also carries `recurring`. Money in must name a source from its list; a money-out reason is a label on the entry, so an entry keeps a reason the owner has since removed from the list. Timestamps and acting account IDs are recorded for opening balances, transactions, voids, source additions and account management. Postgres stores receipt ownership, order, size, checksum and file reference. Voids preserve the audit row and image bytes but remove it from balances and active image reads. A same-user retry against a voided ID returns `duplicate:true`; the row cannot be resurrected.

## Daily backups and restore

The `backup` service is started by Compose and checks every minute, independent of traffic or the owner staying signed in. Default run is 02:00 UTC daily, with automatic retry/catch-up when the service is up after that day's scheduled time. It creates a dated directory with a `pg_dump` custom-format database backup, a receipt archive and SHA-256 checksums. Success is shown only after both outputs are written and atomically renamed. Failed temporary files are not counted as backups. Rotation removes completed dated directories older than the configured retention window (default 14 days). It does not modify receipts. Existing bytes are immutable; dumping first then archiving files means a backup can contain extra newer files but will not miss any file referenced in the database snapshot. Do not delete orphan or voided files by age; they may belong to an audit record, or might be needed for a prior backup.

```sh
docker compose --env-file v2/.env -f v2/compose.yml logs --tail=25 backup
docker compose --env-file v2/.env -f v2/compose.yml exec backup /ops/backup.sh once
docker compose --env-file v2/.env -f v2/compose.yml exec backup ls -lh /backups
```

The local volume is not a disaster recovery copy. Back up the completed backup directories off-host to encrypted storage and keep the v2 `.env` separately in secure storage. Do not expose `/backups`. Backup contents include the ledger, receipt images and password hashes. Never use `down --volumes` on the v2 project as part of normal updates or old-system retirement.

**Restore drill into a new isolated project, not the live database:** Copy `v2/.env` privately to `v2/.env.restore`, keep its database secrets, set `V2_PORT=16100`, and keep writes disabled. In a fresh recovery project, start only Postgres; starting the API before restore would create a schema and cause the restore guard to refuse the target. Replace the timestamp below with the backup directory you chose. Use the exact production backup volume (the default name is `cash-ledger-postgres_backups`).

```sh
docker compose -p cash-ledger-postgres-restore --env-file v2/.env.restore -f v2/compose.yml up -d --wait db
docker compose -p cash-ledger-postgres-restore --env-file v2/.env.restore -f v2/compose.yml --profile recovery run --rm --no-deps --volume cash-ledger-postgres_backups:/source-backups:ro restore /ops/restore.sh 20261218T020000Z --fresh-target
docker compose -p cash-ledger-postgres-restore --env-file v2/.env.restore -f v2/compose.yml up -d --build api
curl -fsS http://127.0.0.1:16100/readyz
```

Confirm the restored balances, count, latest transactions and sample receipt before pointing any proxy to it. The restore checks file hashes, refuses a nonempty target, restores the database in one transaction, and clears sessions and login counters so everyone signs in again. If it fails, keep production running and start over with a separate fresh restore target. When promoting a recovery instance explicitly provision a daily/off-host backup for that instance; the drill starts only its DB and API.

## Old system retirement, later and only after approval

See [retirement checklist](RETIRE-OLD.md). It is intentionally not part of setup. This v2 checkout never reads or mutates the old API, Apps Script deployment or Google Sheet.

## Test locally

From the root, `cd app && npm test && npx expo export --platform android` runs client tests and bundles Android. With Postgres 17, make an empty **dedicated** database, set the standard `PG*` connection variables, then `cd v2 && npm ci && LEDGER_V2_TEST_DB=yes npm test`. That suite upgrades a database that already holds an old deployment's rows. The from-scratch path has its own file and its own untouched database: `LEDGER_V2_FRESH_DB=yes node --test test/fresh.test.mjs`, which skips itself when the variable is not set. The integration tests deliberately refuse a database that already contains the ledger schema. The Compose image builds, reverse proxy, phone activation and backup schedule on the target host still require owner verification.

## The same ledger in a browser (2.5.0)

The app also opens as a web page from this same server, on the same port:

```
https://<your-host>/app
```

`/` redirects there. It is the same screens against the same API and the same database: the balances, the accounts, the entries and their filters, the statement, the chart, the recurring rules, users, settings, editing a recorded entry, its photos and its PDF. Nothing is a second copy of the ledger.

What is different in a browser, and why:

- **Signing in.** A browser has no keychain and no fingerprint, so the password is the sign-in. The session is an `HttpOnly` cookie the page's own scripts cannot read: an injected script has nothing to steal. A write from the page also has to carry a header a cross-site page cannot set, and a request whose `Origin` names another host is refused. Signing out ends that browser's session and clears the copy of the ledger the page kept for offline reading.
- **The phone stays signed in.** Each sign-in now holds its own session (migration 009). Before this release a new sign-in ended the previous one; signing in on the web no longer signs the phone out, and signing out of one leaves the other alone.
- **No fingerprint unlock, no home-screen widget.** Neither has a browser equivalent.
- **Photos and PDFs.** Both come from the browser's file chooser and are resized in the page before upload, so a receipt leaves the browser at the size it would leave the phone. The 10 MB PDF ceiling and the four-photo limit are still the server's.
- **Statement and Excel.** The statement opens the browser's print dialog, where "save as PDF" is; the workbook downloads as a file.
- **Offline.** The page keeps a copy of the ledger in its own storage for reading, and queues an entry recorded with no network, the way the phone does. That copy is removed when the person signs out.

What it adds to the image: `app/web/dist` (the built page, committed with the release) is copied to `/app/web/dist` and served from memory. No bundler runs on the host, and nothing else in the image changes. The API's own routes, `/privacy`, `/healthz` and `/readyz` keep exactly the paths they had, and the phone's bearer-token API is unchanged, so an app from 2.4.0 keeps working against this server.

Upgrade an existing deployment with a backup first. Migration 009 only changes the sessions table and keeps every session that exists, so the phone that is signed in stays signed in.

```sh
docker compose --env-file v2/.env -f v2/compose.yml exec backup /ops/backup.sh once
git pull --ff-only
docker compose --env-file v2/.env -f v2/compose.yml up -d --build --no-deps api backup
curl -fsS http://127.0.0.1:6100/readyz
```

The `--build` is what carries the web build into the image. Set `V2_TRUSTED_PROXY_IPS` to the reverse proxy's own address: with it set, the session cookie is marked `Secure` when the proxy reports https, and the login rate limit sees real client addresses instead of one.

Rebuilding the page after changing the app: `cd app && npm ci && npm run build:web` writes `app/web/dist`, which is committed with the release.
