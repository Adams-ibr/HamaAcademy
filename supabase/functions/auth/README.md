# Supabase Edge Function: `auth`

The whole Hama Academy API, not only auth, as one Supabase Edge Function (Deno).
Routes, status codes and rate limits are in [`AUTH_API.md`](../../../AUTH_API.md). The Vercel frontend proxies `/api/auth/*` to it via `vercel.json`
rewrites, so `VITE_API_URL` stays `https://www.hamaacademy.com`.

## Structure and checks

Deploy the entire `auth` directory as a single function. `index.ts` starts the
server; `router.ts` dispatches requests and applies CORS and cache headers.
`runtime.ts` holds the shared client and HTTP helpers, `identity.ts` handles
sessions and authorization, and feature modules implement the endpoints.

Run these checks from the repository root with Node 24 and Deno 2:

```sh
npm ci
npm test
deno check --node-modules-dir=none --no-lock supabase/functions/auth/index.ts
deno test --allow-env --allow-read --node-modules-dir=none --no-lock tests/*.test.ts
npm run build
node scripts/check-bundle.mjs
```

`node tests/author-publish.docker.mjs` needs Docker and is not part of CI. It
runs an author's save against an admin's publish on a temporary `postgres:17`.
`node tests/last-admin.docker.mjs` does the same for two admins who remove each
other, and `node tests/course-owner.docker.mjs` for a course given to an
instructor who is being demoted.

The bundle budget includes the web entry and its static imports. Route chunks
and optional translations load separately. The web client shares anonymous
catalogue reads in memory for up to 30 seconds (48 entries). Successful writes
clear this cache. Authenticated requests always bypass it.

## Deploy

For a new project, run `schema.sql` once before applying migrations. Existing
projects should apply only outstanding migrations. Apply migrations first, then
deploy the function straight away, then the web app. For `202612250001` to
`202612280002` follow [docs/DEPLOY.md](../../../docs/DEPLOY.md): one of them is
optional and overwrites stored counts, and re-running `202612250002` requires
re-running `202612260001` and then `202612270001`. Re-running `202612250003` requires
re-running `202612250006` and `202612280001`.

The `course-media` bucket is private. Uploaded lesson files are signed for one
hour when an enrolled learner, the course's author or an admin loads the course.
External video hosts must enforce their own access controls. The public `avatars`
bucket is created by `202612250004_avatars_bucket.sql`.

`202612290001_brand_color.sql` moves the stored brand colour from `#1B4E9B` to
`#007A4E` and updates its default. `202612290002_account_retention.sql` adds
`close_account`, which anonymises accounts with orders instead of deleting their
financial records. `202612290003_case_insensitive_email.sql` lowercases existing
emails and adds a unique `lower(email)` index, but only when no profiles already
differ only by letter case; if it logs a notice about duplicates, merge or rename
those accounts and run the migration again.

`ASSESSMENT_START_REQUIRED` is on by default, so an attempt must be started
before questions are shown or answers are accepted. Set it to `false` only
while older clients that submit without starting are still supported.

Passwords use PBKDF2-SHA256 with 600,000 iterations. Existing 100,000-iteration
hashes still verify and are rehashed on the next successful sign-in.

`202612220002_learning.sql` follows Phase 1. It adds per-account carts and
wishlists, course discussions, instructor/student mail, coursework and sales
reports. Only enrolled students and their teachers can access course discussions
and direct messages. The instructor dashboard uses completed orders and UTC
months. Existing line items are attributed to the course's current owner at the
current platform share; new ones snapshot these fields at order creation.
The blog, plans, testimonials and learning paths now read from their database
tables. Populate those tables with approved content before launch.

Configure email delivery with `RESEND_API_KEY` and `EMAIL_FROM` (preferred), or
with `SMTP_PASS` and the SMTP sender settings as a fallback. Set
`PAYSTACK_SECRET_KEY` and configure the Paystack webhook for paid courses,
refunds and disputes.

The sender domain must have SPF, DKIM and DMARC. Verify the sender domain in
Resend and publish the DKIM and SPF records it gives you. If `EMAIL_FROM` or
`SMTP_USER` is on `notify.hamaacademy.com`, verify that subdomain too (root
SPF does not cover it) and add a `_dmarc` record. Without these, confirmation
and reset emails can be rejected or sent to spam.
Use `ALLOWED_ORIGINS` for additional trusted checkout return origins.

```bash
# 1. One-time: log in + init/link the project
supabase login
supabase link --project-ref firbojtflhjdkhnjvgwd

# 2. Set the frontend origin (used in emailed links and as the default allowed origin)
supabase secrets set FRONTEND_URL=https://www.hamaacademy.com

# 3. Apply database changes before the function
supabase db push --remote=firbojtflhjdkhnjvgwd --skip-vault
supabase functions deploy auth --remote=firbojtflhjdkhnjvgwd --use-api
```

`supabase/config.toml` sets `verify_jwt = false` for this function so the public
`register`/`login` routes work without a JWT. After deploying, confirm in the
dashboard (Functions → auth) that "Verify JWT" is off.

## Frontend

`vercel.json` rewrites `/api/auth/:path*` to the function. Redeploy the Vercel app
after adding it. No `VITE_API_URL` change needed.

## Verify

```bash
curl -X POST https://firbojtflhjdkhnjvgwd.supabase.co/functions/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Test","email":"test@example.com","password":"<PASSWORD>"}'
```

This creates a real account and sends a real email, so use an address you own.
Expected: `201` with `{ "user": ..., "pendingConfirmation": true }`. New accounts are
always students; an admin creates or promotes instructors.

## Notes

- Confirm the emailed link, then log in to receive a session token.
- `npm test` also runs on Node 22, from 22.22.2, which `jsdom` asks for.
- Requires the **service role** key, which Supabase injects automatically as
  `SUPABASE_SERVICE_ROLE_KEY` in edge function env.
