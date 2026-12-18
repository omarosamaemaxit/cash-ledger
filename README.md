# Cash Ledger

An Arabic native mobile cash ledger with its own PostgreSQL database. This repository contains only the fresh version, without any Google integration or legacy data.

- [Set up the API, create users, back up, and restore](v2/README.md)
- [Retire the old deployment later, after v2 is verified](v2/RETIRE-OLD.md)

## Mobile app

The native app lives in `app/`. It defaults to `https://cash.inmyhome.qzz.io`. If testing the v2 API on a different HTTPS hostname, set `EXPO_PUBLIC_API_URL` in `app/.env`. The value is compiled into the APK and must not contain credentials. Keep `EXPO_PUBLIC_ALLOW_INSECURE_HTTP=false` for public access. Username/password requires a new APK; the previous version uses a different login contract. The API URL remains configurable.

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
