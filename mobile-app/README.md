# Hama Academy mobile

The Expo 54 app calls the same `/api/auth` Edge Function as the web app.
Apply both LMS migrations and deploy that function before testing a new environment.
`EXPO_PUBLIC_API_URL` is the HTTPS site origin, without `/api/auth`. It defaults
to `https://www.hamaacademy.com`. Never put service keys in Expo public variables.

## Android

Use Node 22.14+ or 24, JDK 17, Android SDK 36, NDK 27.1.12297006 and CMake
3.22.1. Set `JAVA_HOME` and `ANDROID_HOME`. From `mobile-app/`:

```sh
npm ci
npm run typecheck
npx expo export --platform android
NODE_ENV=production npm run build:apk
```

`npm run prebuild` generates `android/` from the Expo config and plugins.
Run `npm run android` for a development build with a connected device.
The standalone APK is `android/app/build/outputs/apk/release/app-release.apk`.
Without a signing configuration it uses the development certificate; this is
for testing only. Use the **Build Android APK** workflow with `signed` enabled
for a production build. Supply `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` as repository secrets. Use the
original signing key and increment `android.versionCode` when shipping updates.

## Device smoke test

1. Browse as a guest, register, confirm by email, sign in and restart. Check that
   an offline restart offers retry and that signing out hides the previous account.
2. Enroll in a free course. Play a lesson, mark it complete and check resume
   and progress on the web. Submit a quiz and check certificate verification.
3. Save a course and open Cart. With a **test** Paystack account, check success,
   cancellation and app restart. Reopen Cart to verify a pending reference.
   Only a completed order from the API should open My Learning.
4. Submit an assignment and post a discussion. Sign in as the instructor,
   reply, grade it in Profile → Teaching dashboard, and check the student's
   notifications, feedback and messages. Verify roster and earnings against web.
