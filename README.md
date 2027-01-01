# Hama Academy

A learning platform with a web app, an Android app and one shared API.

| Path | What it is |
| --- | --- |
| `src/`, `public/`, `index.html` | Web app: React 18, Vite 6, react-router 7, Tailwind. Deployed on Vercel |
| `mobile-app/` | Mobile app: Expo SDK 54, with its own `package.json` ([README](mobile-app/README.md)) |
| `supabase/functions/auth/` | The API, a Supabase Edge Function ([README](supabase/functions/auth/README.md), [routes](AUTH_API.md)) |
| `schema.sql`, `supabase/migrations/` | Database baseline for new projects, then the migrations |
| `tests/` | Database, web client, mobile client and API router tests |
| `.github/workflows/` | Checks and Android builds |

## Run it

Web, with Node 24 as in CI. The build needs Node 20 or later, also on Vercel (set Settings > General > Node.js Version to `20.x` or later, for example `22.x`; `package.json` sets `engines.node` to `>=20`); the tests need a newer one, see the [function README](supabase/functions/auth/README.md#notes).

```sh
npm ci
cp .env.example .env.local
# Set VITE_API_URL to the web origin of your staging deployment in .env.local.
npm run dev      # http://localhost:5173
```

Keep local testing on staging. Allow `http://localhost:5173` in the staging API's `ALLOWED_ORIGINS` to sign in. With `VITE_API_URL` unset, the client uses its own origin. Vercel handles that with the rewrite in `vercel.json`.

For mobile QA, install the mobile dependencies and follow the [mock API setup](mobile-app/README.md#try-it-without-production-data) for a connected device or emulator.

```sh
cd mobile-app
npm ci
```

`mobile-app/android/` is generated and git-ignored. Change `app.json` or `plugins/` instead of editing it.

Tests and checks:

```sh
npm test                                   # database, web and mobile client tests
npm run build && node scripts/check-bundle.mjs
deno check --node-modules-dir=none --no-lock supabase/functions/auth/index.ts
deno test --allow-env --allow-read --node-modules-dir=none --no-lock tests/*.test.ts
(cd mobile-app && npm run typecheck && npx --yes expo-doctor@1)
```

CI uses Deno v2.x and `npx --yes expo-doctor@1`. When the `deno` binary is not installed, the same Deno checks work through npm's runner, for example:

```sh
npx --yes deno@2 test --allow-env --allow-read --node-modules-dir=none --no-lock tests/*.test.ts
```

## Deploy

No workflow updates the database or the API. Release in this order, because newer code relies on newer migrations:

1. Apply outstanding migrations.
2. Deploy the `auth` function.
3. Deploy the web app. If Vercel deploys `main` automatically, do steps 1 and 2 before merging.

[docs/DEPLOY.md](docs/DEPLOY.md) is the runbook for the current release on `fix/qa-release-readiness`: migrations `202612250001` to `202701010002`, checks, data clean-up and rollback. Verify `git rev-parse HEAD` and record the deployed commit in the release notes before deploying. [docs/OWNER-CHECKLIST.md](docs/OWNER-CHECKLIST.md) lists what only the owner can do. First-time setup is in the [function README](supabase/functions/auth/README.md). `vercel.json` rewrites `/api/auth/*` to the function and sets the security headers. The web app includes the `/delete-account` route and draft Terms of Service and Privacy Policy pages in `src/pages/Legal.tsx`; the owner should legally review and approve them before release ([Terms and Privacy](docs/DEPLOY.md#terms-and-privacy)).

## Environment variables

| Where | Names |
| --- | --- |
| Web build | `VITE_API_URL` |
| Mobile build | `EXPO_PUBLIC_API_URL` |
| Edge function, set by Supabase | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` |
| Edge function, set by you | `FRONTEND_URL`, `ALLOWED_ORIGINS`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `ASSESSMENT_START_REQUIRED`; SMTP only when `RESEND_API_KEY` is unset: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SENDER_NAME` |
| `scripts/seed-courses.ts` | `SUPABASE_URL` or `VITE_SUPABASE_URL`; `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_ANON_KEY` |
| GitHub Actions secrets | `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` |

`VITE_*` and `EXPO_PUBLIC_*` values are compiled into the apps and are public, so never put a secret in one. The seed script replaces course content, so do not run it against production. It also needs `@supabase/supabase-js`, which is not in `package.json`.

Email delivery uses Resend when `RESEND_API_KEY` is set. It uses SMTP only when `RESEND_API_KEY` is unset; there is no automatic failover, so remove `RESEND_API_KEY` when intentionally using SMTP. `EMAIL_FROM` defaults to `Hama Academy <noreply@notify.hamaacademy.com>`. Email delivery is release-critical; see [Email delivery](docs/DEPLOY.md#email-delivery).

## Release the Android app

1. Raise `expo.version` and `expo.android.versionCode` in `mobile-app/app.json`, and merge.
2. Push a tag such as `mobile-v1.1.0`, or run **Build Android APK** from the Actions tab with `signed` on.
3. Download `hama-academy-signed-aab` (Google Play) or `hama-academy-signed` (APK for direct install) from the run.

A signed run fails if any of the four secrets is missing, if the keystore holds a debug key, or if the APK or AAB was not signed with that keystore. `ANDROID_KEYSTORE_B64` is the output of `base64 -w0 release.keystore`. Keep a backup of the keystore outside GitHub: installed apps only accept updates signed with the same key. `hama-academy-preview` builds are debug-signed and for testing only.

## Security follow-ups for the owner

The full release list is in [docs/OWNER-CHECKLIST.md](docs/OWNER-CHECKLIST.md).

- [ ] Confirm any previously committed credentials have been rotated and review the public repository's secret-scanning alerts.
- [ ] Create the four `ANDROID_*` signing secrets.
- [ ] Protect `main` and require the `checks` and `mobile` jobs.
- [ ] Enable private vulnerability reporting. See [SECURITY.md](SECURITY.md).
