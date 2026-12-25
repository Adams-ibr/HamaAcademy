# Release runbook: December 2026

How to release what is on `main` at `31515c5`: database migrations `202612250001` to `202612250006`, the `auth` Edge Function, the web app and the Android app.

Statements come from the code in this repository. **Confirm** marks what the code cannot show, such as dashboard settings, CLI behaviour and Paystack's replies.

Do the steps in this order:

1. [Check first](#1-check-first)
2. [Back up](#2-back-up)
3. [Apply the migrations](#3-apply-the-migrations)
4. [Deploy the function](#4-deploy-the-function), straight after step 3
5. [Deploy the web app](#5-deploy-the-web-app), straight after step 4
6. [Check the release](#6-check-the-release)
7. [Clean up data](#7-clean-up-data)
8. [Release the Android app](#8-release-the-android-app)

If something goes wrong, see [Roll back](#9-roll-back). Pick a quiet hour: between steps 3 and 4 some checkouts are refused.

## 1. Check first

- [ ] **Migration history. Confirm** that the project records `202612220001`, `202612220002` and `202612240001` as applied (`supabase migration list`). If they were run by hand, `supabase db push` would try them again and fail, because `202612220001` creates functions that already exist.
- [ ] **Decide on `202612250005_catalog_counters`.** It is optional; see [step 3](#optional-202612250005).
- [ ] **Function secrets. Confirm** that `SMTP_PASS`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY` and `FRONTEND_URL` are set. This release relies on email more than before: new instructors, promotions and email changes all wait for an emailed link.
- [ ] **Paystack webhook. Confirm** that it points to `/webhook/paystack` on this function, for example `https://www.hamaacademy.com/api/auth/webhook/paystack`.

## 2. Back up

- [ ] Take a full database backup and check that you can open it. There are no down migrations, and `202612250005` overwrites numbers that only a backup can bring back. **Confirm** which backups your Supabase plan includes; otherwise use `supabase db dump` or `pg_dump`.
- [ ] **Confirm** whether your backup includes uploaded files. This release does not change any of them.
- [ ] Note the commit of the function that is live now. **Confirm** it: the last version on `main` before these server changes is `3ce7424`.

## 3. Apply the migrations

Apply them in number order.

| Migration | What it does | Why it goes here |
| --- | --- | --- |
| `202612250001_roles_and_accounts` | Pending email column, rate-limit table, progress on unpublished courses, permanent media links | Before `…0003`, which installs a later `record_progress`. If run again after it, that part is skipped |
| `202612250002_order_integrity` | Links enrolments to orders, `refund_order`, flags duplicate payments | Before the new function, which needs its columns and `refund_order`. Before `…0005`, whose triggers deadlock with the older `start_order` |
| `202612250003_curriculum_revision` | Course `revision`, stored order of FAQs and assessments | Before the new function, which sorts by the new `position` columns. Before `…0006` |
| `202612250004_avatars_bucket` | Public `avatars` storage bucket | Any time before the function. Avatar uploads need the bucket |
| `202612250005_catalog_counters` | **Optional.** Real student and course counts | After `…0002`. Nothing depends on it |
| `202612250006_author_status_in_save` | An author's save cannot undo an admin's publish | After `…0003`, which installs an older `save_curriculum`. If you ever run `…0003` again, run this again too |

### Optional: `202612250005`

It **overwrites** these stored numbers with real counts, including any typed in by hand, and keeps them current from then on: `courses.student_count`, `profiles.student_count`, `profiles.course_count` and `categories.course_count`. Numbers shown on the site may drop. To see the effect on courses first:

```sql
select c.title, c.student_count as stored, count(e.id) as real
from public.courses c left join public.enrollments e on e.course_id = c.id
group by c.id having c.student_count <> count(e.id)
order by c.student_count - count(e.id) desc;
```

`supabase db push` applies every outstanding file, **including this one**. To leave it out, move it out of `supabase/migrations/` in your working copy before you push. Do not commit that. If you want it later, the CLI may refuse a file older than the last one applied unless you add `--include-all`: **confirm**.

### Command

From the [function README](../supabase/functions/auth/README.md):

```sh
supabase link --project-ref firbojtflhjdkhnjvgwd
supabase db push --remote=firbojtflhjdkhnjvgwd --skip-vault
```

**Confirm** the flags with `supabase db push --help`; they were not tested for this runbook. Check the list of files it shows before you accept.

Then check that the required migrations are in place. All five values should be `true`:

```sql
select
  to_regprocedure('public.throttle_hit(text,integer)') is not null as m0001,
  to_regprocedure('public.refund_order(uuid)') is not null as m0002,
  exists (select from information_schema.columns where table_schema = 'public'
    and table_name = 'courses' and column_name = 'content_revision') as m0003,
  exists (select from storage.buckets where id = 'avatars' and public) as m0004,
  pg_get_functiondef('public.save_curriculum(uuid,uuid,jsonb,jsonb)'::regprocedure)
    like '%actor_is_admin%' as m0006;
```

Until step 4 is done, the old function still runs on the new database:

- A buyer with an unfinished payment for the same course gets a general `409` at checkout.
- A refund does not remove access. Do not refund until step 4 is done.

## 4. Deploy the function

Immediately after the migrations:

```sh
supabase functions deploy auth --remote=firbojtflhjdkhnjvgwd --use-api
```

**Confirm** the flags with `supabase functions deploy --help`. Then **confirm** in the dashboard that "Verify JWT" is off for `auth`, as in `supabase/config.toml`.

Never deploy this function before the migrations. Registration emails, paid checkout and opening any course would fail.

## 5. Deploy the web app

Vercel blocked the automatic deployments of these merge commits, as reported when they were merged; the repository does not show why. **The owner has to start a deployment of `main`** from the Vercel dashboard. **Confirm** that the live deployment is `31515c5` or later.

Do not leave a gap here. The old web app fills in the old default password when an admin adds an instructor, and the new function accepts any password it is sent. **Do not add instructors until the new web app is live**, and reload admin pages that were already open.

## 6. Check the release

### Basics

- [ ] Register with an address you own, confirm it from the email and sign in.
- [ ] Open a published course, and a lesson as an enrolled learner.
- [ ] Upload a profile picture and reload. This tests the `avatars` bucket.
- [ ] As an instructor, submit a course. It must become *pending*, not *published*.
- [ ] Search the function logs for `THROTTLE_UNAVAILABLE`. If it appears, rate limits are off.

### Client address for rate limits (required)

Rate limits need the visitor's address. The code assumes that Supabase adds to `X-Forwarded-For` rather than replacing it; see the TODO in [`runtime.ts`](../supabase/functions/auth/runtime.ts).

1. Sign in with a throwaway account on the website.
2. Sign in with the same account directly at the function, with a made-up address:

   ```sh
   curl -X POST https://firbojtflhjdkhnjvgwd.supabase.co/functions/v1/auth/login \
     -H 'Content-Type: application/json' -H 'X-Forwarded-For: 203.0.113.7' \
     -d '{"email":"<TEST_EMAIL>","password":"<TEST_PASSWORD>"}'
   ```

3. Compare the stored addresses:

   ```sql
   select ip, user_agent, created_at from public.user_sessions order by created_at desc limit 5;
   ```

| Result | Meaning |
| --- | --- |
| The website sign-in shows your own public address | Correct |
| The website sign-in shows another address, such as Vercel's | Visitors share limits, including 60 registrations an hour. Fix `clientIp` soon |
| `ip` is empty | The function found no address, so the IP limits are off. Fix `clientIp` soon |
| The direct sign-in shows `203.0.113.7` | Callers who skip the website can avoid the IP limits. The code accepts this risk |

Delete the throwaway account afterwards.

### Payments in Paystack test mode

The function has one `PAYSTACK_SECRET_KEY`, so it is in test mode or live mode, never both. Use a separate Supabase project with the same migrations and test keys. If you switch the live project to test keys instead, live webhooks are rejected with `401` until you switch back, and real buyers should be unable to pay (**confirm**).

- [ ] **Success:** pay with a test card. The course opens and the order is *completed*.
- [ ] **Abandoned:** close the payment page and return. `/checkout/verify` answers `409 payment_abandoned`. Buying the same course again within 30 minutes reopens the same payment.
- [ ] **Pending:** pay by bank transfer, if test mode offers one that waits. The answer is `202 payment_pending`, and the webhook completes the order later.
- [ ] **Declined:** `409 payment_failed`, and no enrolment.
- [ ] **Refund:** refund the order under Admin. It becomes *refunded* and the learner loses the course.

### Paystack wording the code assumes

The code recognises some Paystack replies by their text. **Confirm** each in test mode. The rules are in [`payment-rules.ts`](../supabase/functions/auth/payment-rules.ts).

| Assumption | How to test | If it is wrong |
| --- | --- | --- |
| A second refund fails with a message like "Transaction has been fully reversed" (`alreadyRefunded`) | Refund a paid order in Paystack's dashboard, then under Admin | The status `reversed` is checked as well. If both miss, Admin shows an error and access is not removed |
| An unknown reference returns `transaction_not_found` or "Transaction reference not found" (`unknownTransaction`) | Ask Paystack's verify API for a made-up reference | Buyers with an order that never reached Paystack keep getting `payment_in_progress` |
| Final statuses are `success`, `abandoned`, `failed` and `reversed` (`paymentOutcome`) | Read the status in the tests above | Any other status counts as pending, so the buyer waits |

Paystack finishes refunds later. The function removes access as soon as Paystack accepts the refund and ignores `refund.processed` and `refund.failed`, so watch for failed refunds in Paystack's dashboard.

## 7. Clean up data

Run the queries in the Supabase SQL editor and review the rows before you change anything.

### Instructors who gave themselves the role

Until this release anyone could register as an instructor and publish. The database does not record how an account got its role, so review every one that you do not know:

```sql
select p.id, p.name, p.email, p.email_confirmed, p.is_active, p.joined_at,
  count(c.id) filter (where c.status = 'published') as published_courses
from public.profiles p left join public.courses c on c.instructor_id = p.id
where p.role = 'instructor' group by p.id order by p.joined_at desc;
```

To remove the role, change it to student under Admin, Users. "Remove" on the Instructors page also suspends the account. Neither unpublishes the person's courses, so check those too.

### Instructors with the old default password

Until this release, instructors added by an admin got a fixed default password unless the admin typed another. It is in the git history, so treat it as public. Passwords are stored as salted hashes, so a query cannot show who still has it.

Reset every instructor that an admin added before this release. If you are not sure who that is, reset all of them. List the addresses in lower case:

```sql
update public.profiles
set password_hash = 'unusable$' || gen_random_uuid()
where role = 'instructor' and email in ('<EMAIL_1>', '<EMAIL_2>')
returning email;
```

No password matches that value, and a trigger signs out their sessions. Then ask them to use "Forgot password" on the sign-in page. Check first that email delivery works.

### Orders refunded before `202612250002`

Refunds used to leave access in place. This lists refunded orders whose buyer still has the course, including refunds made between steps 3 and 4:

```sql
select o.id as order_id, p.email, i.title, o.created_at, e.id as enrollment_id, e.progress
from public.orders o
join public.order_items i on i.order_id = o.id
join public.profiles p on p.id = o.user_id
join public.enrollments e on e.user_id = o.user_id and e.course_id = i.course_id
where o.status = 'refunded' and (e.order_id is null or e.order_id = o.id)
order by o.created_at;
```

Decide each one by hand, because access may have been given for another reason. Deleting an enrolment also deletes the learner's progress:

```sql
delete from public.enrollments where id in ('<ENROLLMENT_ID>');
```

### Buyers who paid twice

`202612250002` also flags past duplicate payments. Admin, Orders shows them first. A refund returns the **whole** order and removes every course that this order gave, so check orders with several courses before you refund.

### Admin password

- [ ] Change the password of the admin account whose credential was committed in `supabase/create-admin.sql`. It is still in the git history. Changing it signs out every session of that account.
- [ ] Change it anywhere else the same password is used.

## 8. Release the Android app

Do this after step 6, because the workflow builds the app for `https://www.hamaacademy.com`.

1. **Create the signing key once.** If a signed version of the app is already installed or on Google Play, use its existing key instead: **confirm**. Also **confirm** that these `keytool` options suit Google Play.

   ```sh
   keytool -genkeypair -v -keystore release.keystore -alias <ALIAS> \
     -keyalg RSA -keysize 4096 -validity 10000
   ```

   Do not reuse a key made with the old workflow's fallback password, which is in the git history. Keep the file and its passwords in a safe place outside GitHub. Without them you cannot update installed apps.

2. **Add four repository secrets** on GitHub, under Settings, Secrets and variables, Actions:

   | Secret | Value |
   | --- | --- |
   | `ANDROID_KEYSTORE_B64` | Output of `base64 -w0 release.keystore` |
   | `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
   | `ANDROID_KEY_ALIAS` | The alias from step 1 |
   | `ANDROID_KEY_PASSWORD` | Key password; usually the same as the keystore password |

3. **Check the version** in `mobile-app/app.json`, now `1.1.0` with `versionCode` 2. **Confirm** that `versionCode` 2 has not been used on Google Play, which needs a higher number for each upload.
4. **Push the tag** on the commit you want to release:

   ```sh
   git tag mobile-v1.1.0
   git push origin mobile-v1.1.0
   ```

5. **Download the result** from the **Build Android APK** run: `hama-academy-signed-aab` for Google Play, `hama-academy-signed` for direct installs. The run fails if a secret is missing or the build is not signed with your key.
6. Install the APK and go through the smoke test in the [mobile README](../mobile-app/README.md#device-smoke-test).

## 9. Roll back

**Prefer to roll back only the function and the web app, together, and keep the database.** There are no down migrations, and none of these drops a column or table:

| Migration | Only adds? |
| --- | --- |
| `…0001` | Adds a column, a table, functions and a trigger. Replaces `record_progress` |
| `…0002` | Adds columns and `refund_order`, and fills in `enrollments.order_id` and `orders.duplicate_course_ids`. Replaces `start_order` and `fulfill_order` |
| `…0003` | Adds columns and a trigger, and numbers existing FAQs and assessments. Replaces `save_curriculum` and `record_progress` |
| `…0004` | Adds a bucket, or makes an existing `avatars` bucket public |
| `…0005` | Adds functions and triggers, and **overwrites counts** |
| `…0006` | Replaces `save_curriculum` only |

The replaced functions keep their signatures, so the old Edge Function can still call them.

To go back, deploy the function from the commit you noted in step 2, and choose the earlier deployment in Vercel (**confirm** how).

What the old function does on the new database:

- It ignores the new columns. Saving a course works, without the check for other people's changes. Authors still cannot publish by saving, because the database enforces that.
- **The security fixes in the function are gone.** People can register as instructors again, instructors can create published courses, the default password returns, and there are no rate limits.
- Refunds leave access in place again. Afterwards, repeat the refund query in step 7.
- A buyer who left a payment unfinished gets a general `409` for that course every time, because the old function never clears pending orders. A late payment on an order marked `failed` is taken but not completed. Look for these in Paystack's dashboard.
- An email change that was waiting is not finished. The link only confirms the account, and the old address stays.
- Accounts without a usable password can still use "Forgot password".

To stop only the automatic counts from `…0005`:

```sql
drop trigger if exists enrollments_counters_insert on public.enrollments;
drop trigger if exists enrollments_counters_delete on public.enrollments;
drop trigger if exists courses_counters_insert_delete on public.courses;
drop trigger if exists courses_counters_update on public.courses;
```

The earlier numbers come back only from the backup. Do not restore the older `start_order` while these triggers exist, because the two deadlock.

Restoring the whole backup loses every registration, payment and lesson completed since. Use it only if data is damaged.
