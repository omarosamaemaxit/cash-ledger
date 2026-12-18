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

APK: `app/android/app/build/outputs/apk/release/app-release.apk`. The default local debug signature is for sideload tests, not Play Store distribution. Install versions with the same package only when signed by the same trusted key.
