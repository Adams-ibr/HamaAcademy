# Hama Academy mobile

The Expo 54 app calls the same `/api/auth` Edge Function as the web app.
Apply all LMS migrations and deploy that function before testing a new environment.
`EXPO_PUBLIC_API_URL` is the HTTPS site origin, without `/api/auth`. It defaults
to `https://www.hamaacademy.com`. Never put service keys in Expo public variables.

## Languages

Interface text is in `src/locales/en.ts` and `src/locales/ha.ts`, with the same keys in both. Use the website's
Hausa wording (`../src/lib/i18n/resources/ha.ts`) where it has the phrase, and mark other Hausa lines `new`
until a native speaker has checked them. The app starts in the student's own choice from Profile, then in English
on an English phone, then in Hausa. Course content and server messages are shown as they come.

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
for testing only. For a production build, push a `mobile-v*` tag or run the
**Build Android APK** workflow with `signed` enabled. It produces a signed AAB for
Google Play and a signed APK. Supply `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` as repository secrets. Use the
original signing key and increment `android.versionCode` when shipping updates.
The steps are in [docs/DEPLOY.md](../docs/DEPLOY.md#8-release-the-android-app).

Preview builds need a non-production API URL from the `api_url` workflow input or the
`MOBILE_PREVIEW_API_URL` repository variable; otherwise the workflow fails instead of
pointing at production Paystack. Signed and `mobile-v*` tag builds use production.

Play listing assets live in `play-assets/`. `icon.png` stays 1024x1024 RGB because
`app.json` uses it as the Expo/Android app icon; `listing-icon.png` is the 512x512 RGB
Play listing icon, `feature.png` is 1024x500 RGB, and `screenshot-*.png` are 1080x1920
phone screenshots.

## Try it without production data

`dev/mock-api.mjs` is an in-memory copy of the API routes the app calls, with sample
courses in Hausa. It needs no packages and forgets everything when it stops.

```sh
node dev/mock-api.mjs                                    # port 8787, or set PORT
EXPO_PUBLIC_API_URL=http://10.0.2.2:8787 npm run android
```

`10.0.2.2` is this computer as the Android emulator sees it. For a USB phone run
`adb reverse tcp:8787 tcp:8787` and use `http://localhost:8787`. The address is compiled
into the JavaScript; run `npx expo start --clear` if the app still uses the old one.
The mock answers only this computer. For a phone on the same network without USB, start it with
`HOST=0.0.0.0` and use this computer's address; everyone on that network can then reach it.
Use a debug build: release builds block plain HTTP.

Sign in with `student@hama.test` or `instructor@hama.test`, password `hama-test-1`.
These accounts exist only in the mock.

| To test | Do this |
|---|---|
| Registration | Open the confirmation link that the mock prints. |
| Confirmation email not sent (503) | Register an address that starts with `noemail`. |
| Payment | Buy "Python don Masu Farawa", then **Pay**, **Decline the card**, the bank transfer, which stays pending for 20 seconds, or **Pay a different amount**, which only support can settle. |
| The server before its checkout and rate-limit changes | Start the mock with `MOCK_LEGACY=1`. |
| Too many attempts (429) | Sign in more than ten times with one address. |
| A course unpublished after enrolling | Open `http://localhost:8787/mock/unpublish?slug=tushen-zane-da-figma`. |
| A refunded course | Open `http://localhost:8787/mock/refund?slug=python-don-masu-farawa`. The course answers 403 and saving progress 422, as on the server. |
| An expired sign-in (401) | Open `http://localhost:8787/mock/expire`. |
| Server errors | Open `http://localhost:8787/mock/fail?status=500`. Add `&path=/me/orders` for one route; `status=0` never answers. `http://localhost:8787/mock/fail` ends it. |
| Quiz and certificate | "Tushen Zane da Figma": finish it and pass "Gwajin zane". |
| Videos | "Robotics da Arduino": YouTube, Vimeo, an mp4 file and a broken link. |
| HTML lessons | "Launi da rubutu", "Darasin bidiyo a cikin rubutu", and "Hoto da tebur" with a photo and a table. |
| A PDF lesson | "Takardar taimako" in "Gina Shafin Yanar Gizo". |
| Covers | A photo, the course editor's SVG, none, and a broken link. |
| Progress that cannot be saved | Open `http://localhost:8787/mock/progress?fail=1`; `fail=0` ends it. |
| The support address from the server | "Contact support" writes to `support@hama.test`. |
| Slow network | Start the mock with `MOCK_DELAY_MS=2000`. |

Community, messages, assignments, notifications and teaching start empty. `MOCK_SECTIONS=1` fills them, and adds
timed and written quizzes, `admin@hama.test`, and `new@hama.test`, who has nothing yet. `MOCK_MESSAGES=300` makes a long
conversation and `MOCK_COURSES=200` a long catalogue. To make one route fail or answer slowly, open
`http://localhost:8787/mock/section?path=/me/messages&method=POST&status=500` (or `ms=5000`), and
`/mock/section` to end it. Uploaded media with expiring links needs the real server.

## Device smoke test

1. Browse as a guest, register, confirm by email, sign in and restart. Check that
   an offline restart keeps the account, shows a retry where content is missing, and that
   signing out hides the previous account.
2. Enroll in a free course. Play a lesson, mark it complete and check resume
   and progress on the web. Submit a quiz and check certificate verification.
3. Save a course and open Cart. With a **test** Paystack account, check success,
   cancellation and app restart. Payment opens inside the app. After a restart, Cart
   offers to check the pending reference. Only a completed order from the API should
   open the course.
4. Submit an assignment and post a discussion. Sign in as the instructor,
   reply, grade it in Profile → Teaching dashboard, and check the student's
   notifications, feedback and messages. Verify roster and earnings against web.
