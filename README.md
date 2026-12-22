# Cash Ledger

An Arabic native mobile cash ledger with its own PostgreSQL database. This repository contains only the fresh version, without any Google integration or legacy data.

<!-- releases:start -->
### تحميل التطبيق / Download the app (APK)

| النسخة | التاريخ | الحجم | التحميل |
| --- | --- | --- | --- |
| 2.10.0 (25) | 2026-12-22 | 24.3 MB | [تنزيل APK](https://drive.usercontent.google.com/download?id=1O8i-Eztgieq4XokDofLIJCrzoEtKgnGR&export=download&confirm=t) |
| 2.9.0 (24) | 2026-12-20 | 24.3 MB | [تنزيل APK](https://drive.usercontent.google.com/download?id=13SKWubFzuPZ9ZixxdYDBK5bEYD0YinIF&export=download&confirm=t) |
| 2.8.0 (23) | 2026-12-20 | 24.3 MB | [تنزيل APK](https://drive.usercontent.google.com/download?id=1JRHHuZZSEAPRiZNdB0EmZhl39jPf9Pfd&export=download&confirm=t) |
| 2.7.0 (22) | 2026-12-20 | 24.3 MB | [تنزيل APK](https://drive.usercontent.google.com/download?id=1ByRgpY5_UpabKeSBMeQM2orGPEBefPM0&export=download&confirm=t) |
| 2.6.0 (21) | 2026-12-20 | 24.3 MB | [تنزيل APK](https://drive.usercontent.google.com/download?id=1sjzshtgpA6h3Wp5ceb9uTfhX5zYcWhpX&export=download&confirm=t) |

آخر 5 نسخ محفوظة على Google Drive. الأقدم بيتمسح لوحده. / The newest 5 builds, older ones are removed automatically.
<!-- releases:end -->

- [Set up the API, create users, back up, and restore](v2/README.md)
- [The same ledger in a browser](v2/README.md#the-same-ledger-in-a-browser-250)
- [Retire the old deployment later, after v2 is verified](v2/RETIRE-OLD.md)

## Web app

The server serves the same app as a web page, on its own port, at `/app` (`/` redirects there). It is the same screens and the same data as the phone: no second database, no separate login system.

```sh
cd app
npm ci
npm run build:web     # writes app/web/dist, which the API image carries
```

`app/web/entry.jsx` mounts the app's own components on react-native-web, and `app/web/shims/` stands in for the phone's native modules (file pickers, canvas resize, printing, the widget) with the browser's own equivalent. The built `app/web/dist` is committed, so the server image needs no bundler and the host needs no network to npm.

## Mobile app

The native app lives in `app/`. No server address is compiled into it: on first start it asks for one, checks it, and keeps it, so the same APK serves any host. Keep `EXPO_PUBLIC_ALLOW_INSECURE_HTTP=false` for public access; a plain-http address is accepted only on a private network. Username/password requires this release or newer; the 1.5.x APK uses a different login contract.

```sh
cd app
npm ci
cp .env.example .env
npm test
npx expo export --platform android
```

For local sideload packaging, install JDK 17, Android SDK platform 36, build tools 36.0.0, NDK 27.1.12297006 and CMake 3.22.1, and set `JAVA_HOME` and `ANDROID_HOME`. Then from `app/`:

```sh
npx expo prebuild --platform android
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```

### A date you pick, and notes for everybody (mobile 2.10.0)

The date on a new entry is no longer typed. Tapping it opens a month you page through: the day you
pick is the day the entry is recorded, the current month opens on it, and a day that has not
happened yet cannot be picked, because the server refuses a future date anyway. The same field is
used when an entry is edited, on the phone and in the browser, in Arabic and in English.

Notifications are no longer the owner's alone. Everybody hears what somebody else recorded:

- **Each person gets their own list.** A member sees the owner's entries and the other members';
  the owner sees theirs. The header button and its count are on every account.
- **Your own work is still not news to you.** Recording, changing or reconciling an entry writes a
  note for everybody else and none for the person who did it. A deactivated account gets none.
- **An empty list is a starting point, not a reason to stay quiet.** The first entry anybody else
  records after you open the app now raises the banner; before this release the first one after an
  empty list was counted but never announced.
- **Nothing else changed.** No push notification, no approval step, and the entry still saves the
  moment it is saved.

This release needs the server from the same commit: migration 012 addresses each note to its
recipient. Against an older API the notifications screen says the server needs updating, and
everything else works.

### What other people record, told to the owner (mobile 2.7.0)

Anyone who is not the owner records an entry and it reaches him: a button in the app's header,
**الإشعارات**, carrying the number he has not opened yet.

- **The entry itself is unchanged.** A member's entry is saved the moment they save it, exactly as
  before: nothing waits for approval, and the balances count it straight away.
- **What he is told.** Who recorded it, whether it was recorded or changed, money in or out, the
  amount, the account, and the note if there is one.
- **What is not news.** His own entries write nothing, a save that changed nothing writes nothing,
  and the entries the server posts from a recurring rule are nobody's work in particular.
- **The list.** The button opens the newest 100 notes. Opening it clears the count; the rows that
  were new keep saying so until the next check.
- **While the app is open.** An entry that lands while he has the app in front of him also appears
  as a banner on whatever screen he is on, and tapping the banner opens the list.
- **Not a push notification.** The app asks the server once a minute while it is open. Nothing
  arrives while the app is closed, and nothing goes through Google, Firebase or Expo.
- **The notes outlive the entry.** An entry edited or deleted afterwards does not rewrite what he
  was told about it.

This release needs the server from the same commit: migration 010 adds the notes table. Against an
older API the notifications screen says the server needs updating, and everything else works.
2.10.0 widened this from the owner alone to every user; the section above replaces this rule.

### Receipts and a PDF on money in too (mobile 2.9.0)

Money in now carries the same documents money out has always had: photograph a receipt, pick up to
four photos, attach a PDF, open it page by page inside the app, replace it, remove it.

- **The server was the real limit.** Money in refused photos with 400 and refused a PDF outright, so
  this was not only a hidden button: the rule is gone from both the recording path and the
  after-the-fact attach path, and the app's form is open in both directions.
- **The same limits.** Four photos, a PDF up to 10 MB, JPEG only, and the same reading path as an
  expense: the server renders the pages and the app shows them.
- **Changing direction keeps the documents.** An entry may move between money in and money out with
  its photos and its PDF still attached; nothing has to be removed first.
- **Money out is untouched.** Same screens, same rules, same reading.
- **Both languages, both screens.** The phone and the browser build.

This release needs the server from the same commit: an older API still refuses documents on money
in, and the app says the server needs updating.

### Changing a role instead of remaking the account (mobile 2.8.0)

An account created with the wrong role no longer has to be deleted and made again. Settings →
**إدارة المستخدمين** gives every account a **تعديل الصلاحية** button that moves it between owner,
member and viewer, the owner's own account included.

- **Real, and enforced on the server.** Only an owner may change a role; a member who asks is
  refused before anything else is looked at. The screen is not the guard.
- **It lands on the next action.** Every request reads the role from the account itself, so a
  member demoted to viewer is refused the next thing they try to save, with their session intact.
  Nobody signs out and nothing restarts.
- **The last owner stays.** The only owner on the server cannot be demoted, by someone else or by
  themselves. The screen says why and keeps the confirm button off; with a second owner in place,
  an owner may step down.
- **The trail.** Each change writes one `user_admin_events` row: who changed it, whose role it was,
  when, and the role before and after, the way an entry's edit keeps both sides of the change.
  Asking for the role an account already has changes nothing and writes nothing.
- **Both languages, both screens.** The phone and the browser build show the same button, the same
  message and the same refusal.

This release needs the server from the same commit: migration 011 adds the audit column and the
`change_role` action. Against an older API the button answers 404 and everything else works.

### A PDF document on an entry, read inside the app (mobile 2.4.0)

A document is not always a photo. An entry can now carry a PDF beside its photos: the supplier's
invoice, a signed contract, a receipt that arrived by email.

- **Attaching.** From the entry screen while recording, or from the entry afterwards: pick a PDF,
  up to **10 MB** (the ceiling the server enforces; the app checks it first so a scan never starts
  an upload that will be refused). One document per entry; attaching another replaces it.
- **Reading it inside the app.** The server renders the PDF's pages to JPEG when it arrives — with
  MuPDF compiled to WebAssembly, so there is no native build and no font package to install — and
  the app shows them page by page through the same image path the receipt photos already use.
  Arabic in a PDF renders correctly, which a plain PDF library does not always manage.
- **The original is kept.** The file is stored byte for byte and served at
  `GET /v1/transactions/:id/document` as `application/pdf`, so a print or a share still hands over
  the real document rather than a picture of it.
- **Removing.** The document can be taken off an entry at any time; the pages and the file go with
  it, and the audit keeps who did it and when.
- **Same rules as the rest.** Owner and member can attach and remove; a viewer is refused on the
  server. Money in carries no document, so an entry holding one has to lose it before it can
  become money in. Attaching needs the server: a PDF is not queued on the phone the way an entry
  is.
- **A long file.** The first 30 pages are rendered for reading; the whole file is still stored and
  served, and the app says how many pages the document holds.
- **Audit.** Every attach, replace and remove writes one `transaction_edits` row with the actor,
  the time and what changed, exactly like an edit.
- **Upgrade.** Migration 008 runs on startup inside one transaction: it adds two tables and widens
  the audit action list. Existing entries, photos, documents and actors are untouched.

This release needs the server from the same commit. Against an older API the document buttons
answer 404; everything else keeps working.

### Reconciling an account to the balance you can see (mobile 2.6.0)

A ledger drifts: a fee he forgot, a cash payment nobody wrote down. Instead of living with a
balance he no longer trusts, he types the figure he can actually see and the ledger meets him there.

- **Where.** From an account: a **تسوية / Reconcile** button beside the entry button. It asks the
  server for that account's balance when it opens, so the gap it shows is the gap that gets
  recorded rather than a figure from a stale list.
- **What it shows.** The real balance he types, the balance in the ledger, and the difference
  between them, with which way it will be recorded: "هيتسجل مصروف بمبلغ ١٬٨٦٢٫٥٠ باسم «فرق تسوية»".
- **What it writes.** One ordinary entry, named **فرق تسوية** / Reconciliation difference, dated the
  day it is recorded in Cairo, for exactly the difference — money in when the real balance is
  higher, money out when it is lower. The account's balance then stands on the figure he typed.
- **Nothing is hidden.** The gap is a normal entry: it appears in the account's entries, on the
  home screen, in the statement, in the Excel and PDF exports, and it can be edited, voided or
  deleted like any other. Repeated gaps are repeated entries, which is how a pattern of missing
  entries becomes visible instead of being absorbed into a number.
- **No gap, no entry.** A figure that already matches writes nothing at all and says so.
- **Who.** Owner and member. A viewer is refused on the server with `ROLE_READ_ONLY`, the same as
  every other write; the app also hides the button.
- **An account with no opening balance** is refused with `RECONCILE_NO_OPENING`, because there is no
  balance to compare the real one with. The screen points at the opening-balance screen.
- **The route.** `POST /v1/accounts/:name/reconcile` with `{amount, note?, id?}` answers
  `{ok, changed, balance, difference, entry}`. The optional `id` makes a repeated submit one
  reconciliation instead of two: the second call answers `duplicate` and writes nothing.
- **No migration.** Nothing new is stored: the gap is an entry like the ones the ledger already
  holds. The label belongs to the server rather than to the owner's lists, so a fresh install still
  starts with no accounts and no sources at all.
- **Phone and browser.** Both, from the same code: the account screen and the form are one set of
  components, and the wide layout puts them in the desktop shell.

This release needs the server from the same commit: against an older API the reconcile route
answers 404 and the screen says the operation did not complete. Everything else keeps working.

### Editing a recorded entry, and its document afterwards (mobile 2.3.0)

An entry no longer freezes the moment it is saved. He records the expense now and adds the paper
later: the amount, the date, the account, the reason, the note and the photos all stay open.

- **What can change.** The amount, the date, the account, the reason from the expense list, the
  note, and the entry's photos, on an expense and on money in alike. A voided entry is refused
  (`ENTRY_VOIDED`): it is not part of the ledger any more.
- **Who.** Owner and member. A viewer is refused on the server with `ROLE_READ_ONLY`, the same as
  every other write; the app also hides the button.
- **Every change is kept.** One `transaction_edits` row per change carries the actor, the time and
  both sides of what changed, so the numbers stay worth trusting. The entry row also carries
  `edited_by` and `edited_at`, and the list says "اتعدّلت بواسطة …" under the entry. Saving the form
  without changing anything writes no history. A real delete of an entry (or of its account) keeps
  that history, the way an account's audit row keeps its name after the account is gone.
- **The document.** `POST /v1/transactions/:id/receipts` appends one to four photos and
  `DELETE /v1/transactions/:id/receipts/:position` takes one off; the remaining photos close the
  gap so the app keeps asking for a photo by its place, 0..count-1. Money in carries no document,
  so an entry that holds photos has to lose them before it can become money in.
- **The document is a photo here.** JPEG, up to four per entry, 4 MB each — the rule the entry form
  already followed. A PDF arrived in 2.4.0, beside the photos rather than instead of them.
- **Editing needs the server.** A change is not queued on the phone the way a new entry is; with no
  network the screen says so and changes nothing.
- **Upgrade.** Migration 007 runs on startup inside one transaction and only adds a table, an index
  and three columns. Existing entries, their photos and their actors are untouched.

This release needs the server from the same commit. Against an older API the edit button answers
404 and the screen says the server has to be updated first; everything else keeps working.

### A clean install starts empty, and the first run creates the owner (mobile 2.2.0)

Everything the repository used to seed is gone: no accounts, no source labels, no users, no
transactions. A fresh clone against an empty database comes up empty, and a fresh install of the
APK walks the first person through creating the owner.

- The two migrations that carried the first deployment's own rows now write nothing. A database
  that already applied them keeps every row: `v2/db.mjs` re-bases the digest recorded for those two
  files instead of re-running them, so an existing server starts on this release unchanged.
- `GET /v1/auth/bootstrap` says whether a server still needs its owner; `POST /v1/auth/bootstrap`
  creates that owner and signs them in, in one step. It is refused as soon as an active owner
  exists (`OWNER_ALREADY_EXISTS`), and the password goes through the same policy as every other.
- The app asks that question once a server address is accepted, and again on a saved address at
  start. On an empty server it shows **أول مستخدم** / **First user** - display name, username,
  password twice - instead of a sign-in form. An older server answers 404 there, which the app
  reads as "this server has users" and shows the normal sign-in form.
- After the owner exists the ledger is still empty: the owner adds an account and a money-in source
  from Settings, and the home screen says so instead of showing zeros.

The console path (`admin.mjs bootstrap-owner`) still exists for a server with no phone at hand, and
refuses a second owner the same way. Two tests prove the path: `v2/test/fresh.test.mjs` goes from an
empty database to a first owner over HTTP, and `v2/test/postgres.test.mjs` upgrades a database that
already holds the old seeded rows without losing one of them.

This release needs the server from the same commit for the two bootstrap routes. Against an older
API the app still signs in normally; the 2.1.1 app against a 2.2.0 server signs in normally too,
but it cannot create a first owner, so a brand-new server needs 2.2.0 or the console command.

### Keyboard and the field you are typing in (mobile 2.1.1)

On a tablet the keyboard covered the field being typed in. It showed up first on the
server-address screen of setup, where the keyboard hid the input completely.

- The app now makes room for the keyboard itself: the scrolling column ends where the keyboard
  starts, and the field that takes focus is scrolled above it with a little room to spare.
- This covers every form, not only setup: sign-in, a new entry, the filters, a statement's date
  range, opening balances, accounts, lists, users and recurring rules. Every text input in the
  app is the same `Field` inside the same scrolling column, so they all move together.
- Android with edge-to-edge (Expo SDK 54 and later) no longer shrinks the window for the
  keyboard, which is why the old `KeyboardAvoidingView` on the two setup screens did nothing on
  Android. `app/src/keyboard.jsx` replaces it: `app/src/keyboard-inset.mjs` works out how much
  of the window the keyboard covers from the numbers React Native reports, and
  `app/test/keyboard.test.mjs` covers that arithmetic.
- With the keyboard closed the layout is exactly as before, in both themes and both languages.

No server change and no migration: 2.1.1 talks to the same API as 2.1.0.

### Home-screen widget (mobile 2.1.0)

A four-cell-wide widget with today's money in and money out, and a `+` that opens the entry screen.

- The totals are today's entries as the app has them, including entries still waiting to upload.
  An entry the server refused is not counted. The widget reads a small file the app keeps on the
  phone (`cash-ledger/widget.json`), so it never needs the server or the session.
- The day rolls over by itself: a file written yesterday renders as "nothing recorded today yet"
  rather than yesterday's totals, and Android refreshes the widget every 30 minutes.
- Tapping the card opens the app; the `+` opens the entry screen through the `cashledger://add`
  deep link.
- Light and dark follow the system, and the accent follows the colour picked in Settings.

This is a native Android piece (`react-native-android-widget`, registered through its Expo config
plugin), so it only arrives with a new APK — there is no server change and no data migration.
`app/assets/widget-preview.png` is the picture Android shows in the widget picker.

To put it on the home screen: long-press an empty spot, choose **Widgets**, open **Cash Ledger**,
and drag **Cash Ledger** out. It can be widened to four cells or made taller; the layout is built
for one row and grows from there.

### Cash Ledger name and icon (mobile 2.0.0)

- The launcher name is **Cash Ledger**. The title inside the app is unchanged, in Arabic as before.
- New icon: three ledger lines on the brand deep green `#094507`. `app/assets/icon.png` is the
  1024 artwork; `app/assets/foreground.png` is the adaptive foreground, the same three lines placed
  inside Android's 72/108 safe zone, over `adaptiveIcon.backgroundColor: '#094507'`, so the launcher's
  mask crops the background and never the lines.
- No server change. 2.0.0 talks to the same API as 1.9.0.

### Recurring entries, a monthly chart and a PDF statement (mobile 1.9.0)

Three additions he picked:

- **Recurring entries.** A rule carries the amount, the account, the reason and the day of the month,
  and the API posts it on that day. The poster runs inside the `api` container, so it happens whether
  or not his phone is on. A rule never posts before the day it was written; a day the month does not
  have posts on that month's last day; a rule whose account was deleted stops itself and says so on
  the rule. A late pass only writes into this month and the one before it, and counts anything older
  as missed on the rule instead of changing a month he has already read. One entry per rule per month
  is held by a unique index, so a restart or a second pass cannot double-post. Rules are the owner's
  to write, like accounts and the two lists. The planning is `v2/recurring.mjs` on the server and
  `app/src/recurring.mjs` on the phone, each covered by its own test.
- **A monthly chart.** Money in beside money out for the last twelve months, computed from the rows
  the app already holds, so it opens offline. It follows the palette colour and the light/dark and
  Arabic/English settings. The arithmetic is `app/src/chart.mjs`.
- **The statement as a PDF.** The statement screen prints itself to a PDF on the phone and hands it to
  the system share sheet, which is how it reaches WhatsApp. `app/src/statement-html.mjs` builds the
  page and `expo-print` prints it; it carries the account, the period, the opening and closing
  balances, and every movement with the balance after it. It needs no network.

This release needs the server: migration 006 and the poster. See the API README for the redeploy.

### Statement for a period, search and filters (mobile 1.7.0)

The app can now print a statement for one account and one period: the balance it started with,
the entries inside it oldest first with the balance after each one, and the balance it ended with.
The entries tab has a search box and filters (period, account, in/out, amount, a word in the note),
and the Excel export writes exactly the rows on screen. The statement exports too, with its period
and both balances on the summary sheet.

No server change: the statement is computed on the phone from the accounts and entries the API
already returns, so it also opens offline from the cached copy. The arithmetic lives in
`app/src/report.mjs` and is covered by `app/test/report.test.mjs`.

APK: `app/android/app/build/outputs/apk/release/app-release.apk`. The default local debug signature is for sideload tests, not Play Store distribution. Install versions with the same package only when signed by the same trusted key.
