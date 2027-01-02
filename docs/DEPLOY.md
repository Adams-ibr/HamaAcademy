# Release runbook

How to release the current release commit: database migrations `202612250001` to `202612250006`, `202612260001` and `202612260002`, plus `202612270001`, `202612270002`, `202612280001`, `202612280002`, `202612290001` to `202612290003`, `202701010001` to `202701010003`, `202701020001`, the `auth` Edge Function, the web app and the Android app.

Release target: the current `HEAD` on `fix/qa-release-readiness`. Confirm the working tree is clean and record `git rev-parse HEAD` in the release notes before deploying.

Statements come from the code in this repository. **Confirm** marks what the code cannot show, such as dashboard settings, CLI behaviour and Paystack's replies.

The short list for the repository owner is [OWNER-CHECKLIST.md](OWNER-CHECKLIST.md).

Do the steps in this order:

1. [Check first](#1-check-first)
2. [Back up](#2-back-up)
3. [Apply the migrations](#3-apply-the-migrations)
4. [Deploy the function](#4-deploy-the-function), straight after step 3
5. [Deploy the web app](#5-deploy-the-web-app), straight after step 4
6. [Check the release](#6-check-the-release)
7. [Clean up data](#7-clean-up-data)
8. [Release the Android app](#8-release-the-android-app)
9. [Supply the missing content](#9-supply-the-missing-content)

If something goes wrong, see [Roll back](#10-roll-back). Pick a quiet hour: between steps 3 and 4 some checkouts are refused.

## 1. Check first

- [ ] **Migration history. Confirm** that the project records `202612220001`, `202612220002` and `202612240001` as applied (`supabase migration list`). If they were run by hand, `supabase db push` would try them again and fail, because `202612220001` creates functions that already exist.
- [ ] **Decide on `202612250005_catalog_counters`.** It is optional; see [step 3](#optional-202612250005).
- [ ] **Function secrets. Confirm** that email delivery is configured as described in [Email delivery](#email-delivery) (release-critical), and that `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `FRONTEND_URL` and `ALLOWED_ORIGINS` (when additional origins are needed) are set.
- [ ] **Paystack webhook. Confirm** that it points to `/webhook/paystack` on this function, for example `https://www.hamaacademy.com/api/auth/webhook/paystack`. Test mode and live mode have separate settings: **confirm** both. Refunds and disputes now depend on it, not only payments.
- [ ] **Paystack events. Confirm** that Paystack sends `charge.success`, the `refund.*` events and the `charge.dispute.*` events to that URL, and whether any of them has to be turned on.
- [ ] **Vercel's Node.js version. Confirm** in the Vercel project under Settings, General, Node.js Version that it is `20.x` or later (for example `22.x`; CI builds with Node 24). `react-router` 7 requires Node 20 or later and `package.json` sets `engines.node` to `>=20` so Vercel can enforce it.
- [ ] **Brand color (existing databases).** Confirm that `#007A4E` is set as the platform primary color. The `schema.sql` default changed to `#007A4E`, but existing databases keep their stored value; do not rely on a migration alone. Set it explicitly as described in [Brand color and support email](#brand-color-and-support-email).
- [ ] **Admins.** Check that at least one admin you can sign in as is active and has a confirmed email. From `202612260002` on, the last such account cannot be demoted, suspended or deleted:

  ```sql
  select id, name, email, is_active, email_confirmed from public.profiles where role = 'admin';
  ```

### Email delivery

Email delivery is release-critical. Registration confirmation, password resets, new-instructor setup, promotions and email changes all wait for an emailed link, so an unconfigured or rejected sender blocks those flows.

The `auth` function uses Resend when `RESEND_API_KEY` is set. It uses SMTP (`SMTP_*`, Zoho by default) only when `RESEND_API_KEY` is unset. There is no automatic failover: if Resend is configured and fails, the function returns an error and does not retry through SMTP. When intentionally using SMTP, remove `RESEND_API_KEY` from Supabase secrets. Set `EMAIL_FROM` (default `Hama Academy <noreply@notify.hamaacademy.com>`) for the Resend sender. SMTP sends from `SMTP_USER` with the `SMTP_SENDER_NAME` display name.

New users reported that confirmation emails never arrive. The production function previously had no `SMTP_PASS` and the sending domain lacked complete mail authentication.

Before release:

1. Choose one provider. For Resend, set `RESEND_API_KEY` and `EMAIL_FROM`. For SMTP, remove `RESEND_API_KEY` and set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_SENDER_NAME`. Confirm `FRONTEND_URL` in both cases.
2. Verify the actual sender domain used by Resend/SMTP and `EMAIL_FROM`/`SMTP_USER`. The default `EMAIL_FROM` uses `notify.hamaacademy.com`; verify that subdomain in Resend, because the root SPF record only covers the root domain, and publish every DKIM and SPF record Resend shows.
3. Publish DMARC for the sending domain after SPF and DKIM pass. For the default domain this is an owner action and remains unresolved until done:

   ```dns
   _dmarc.hamaacademy.com  TXT  "v=DMARC1; p=quarantine; rua=mailto:info@hamaacademy.com"
   ```

   Confirm the reporting mailbox before publishing.
4. Set the function secrets in Supabase, then deploy the `auth` function in step 4.
5. Register with a Gmail or Outlook address, confirm the link, request a password reset, and check the message headers for SPF, DKIM and DMARC pass.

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
| `202612260001_refund_events` | Refund status, disputes and admin decisions on orders; keeps the enrolments that a refund removes, so that a failed refund can give them back | After `202612250002`, whose columns it uses and whose `refund_order` it replaces. **If `202612250002` is ever run again, run this again after it**, or refunds delete progress for good. Before the new function |
| `202612260002_admin_guard_and_forum` | Keeps the last active admin; enrolled learners keep the forum of an unpublished course | In number order. It does not depend on `202612260001` or on the function |
| `202612270001_legacy_refund_failures` | A refund from before `202612260001` that fails waits for an admin; restored access always belongs to its order; an admin's decision is checked against the current refund | After `202612260001`, three of whose functions it replaces. **If `202612260001` is ever run again, run this again after it**. Before the new function, which needs `settle_refund` |
| `202612270002_course_owner_role` | Only instructors and admins can own courses | Before the new function, which relies on it. It does not depend on the other files dated `20261226` and `20261227` |
| `202612280001_assessment_attempts` | Stores an attempt when it starts, with its deadline, and the learner's answers so far, which are scored if the time runs out. Assessments with only essays, or without questions, no longer block certificates | After `202612250003`, whose `record_progress` it replaces. **If `202612250003` is ever run again, run this again after it.** Before the new function, which needs `start_attempt` |
| `202612280002_effective_price` | Price after discount, for the catalogue's filters and order | Before the new function, which sorts by it. Rewrites the `courses` table, which blocks it for a moment |
| `202612290001_brand_color` | Moves the old blue brand colour (`#1B4E9B`) to `#007A4E` and updates the default | Idempotent; safe after `202612250001` |
| `202612290002_account_retention` | Adds `close_account`, which anonymises accounts with orders instead of cascading their financial records | Before the new auth function, which calls it on account deletion |
| `202612290003_case_insensitive_email` | Lowercases emails and adds a unique lower(email) index when no case-only duplicates exist | After profiles exist; if a case-only duplicate exists, it logs a notice and skips the index—resolve duplicates and rerun |
| `202701010001_course_preview_video` | Adds `courses.preview_video`, canonicalises uploaded preview URLs, and carries the field through `save_curriculum` | Before the new auth function, which reads and signs preview video URLs |
| `202701010002_course_media_bucket` | Ensures the private `course-media` bucket exists with video/image/PDF limits | Before uploading lesson media or preview videos |
| `202701020001_course_thumbnail_bucket` | Aligns the public `course-thumbnails` bucket with WebP/PNG/JPEG cover uploads and a 5 MB limit | Before using the admin cover upload |

In this table and in [Roll back](#10-roll-back), `…0001` to `…0006` mean the `20261225` files.

### The last-admin trigger

`202612260002` adds a trigger to `profiles`. It affects scripts and restores that change this table directly:

- Adding accounts, and making an account an admin with `supabase/create-admin.sql`, work as before.
- A statement that demotes, suspends, unconfirms or deletes the last active, confirmed admin fails with `The last active admin must remain`. So does a plain `delete from profiles`. Make someone else an admin first; an account with an unconfirmed email does not count.
- In a `repeatable read` or `serializable` transaction, removing any active admin fails, even if others remain. Use the default isolation level.
- To empty and refill the table on purpose, for example for a data-only restore, turn the trigger off, and back on in the same session:

  ```sql
  alter table public.profiles disable trigger keep_an_active_admin;
  -- restore the data here
  alter table public.profiles enable trigger keep_an_active_admin;
  ```

### The course-owner triggers

`202612270002` adds a trigger to `profiles` and one to `courses`. Existing rows are not checked. From then on, a statement that takes the role `instructor` or `admin` from someone who owns courses fails, and so does one that gives a course to anyone else. Suspending an owner still works. List courses that already break the rule, and give them to someone else:

```sql
select c.id, c.title, p.email, p.role
from public.courses c join public.profiles p on p.id = c.instructor_id
where p.role not in ('instructor', 'admin');
```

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

Then check that the required migrations are in place. All eleven values should be `true`:

```sql
select
  to_regprocedure('public.throttle_hit(text,integer)') is not null as m0001,
  to_regprocedure('public.refund_order(uuid)') is not null as m0002,
  exists (select from information_schema.columns where table_schema = 'public'
    and table_name = 'courses' and column_name = 'content_revision') as m0003,
  exists (select from storage.buckets where id = 'avatars' and public) as m0004,
  pg_get_functiondef('public.save_curriculum(uuid,uuid,jsonb,jsonb)'::regprocedure)
    like '%actor_is_admin%' as m0006,
  to_regprocedure('public.resolve_refund(uuid,uuid,text,text)') is not null
    and pg_get_functiondef('public.refund_order(uuid)'::regprocedure)
      like '%revoked_enrollments%' as refund_events,
  coalesce(pg_get_functiondef(to_regprocedure('public.apply_refund_event(text,text,bigint,text)'))
    like '%failed_needs_review%', false)
    and to_regprocedure('public.settle_refund(uuid,uuid,text,text,text,boolean)') is not null as legacy_refunds,
  (select count(*) = 2 from pg_trigger where tgname in ('keep_course_owner_role', 'courses_owner_is_author')
    and tgenabled <> 'D') as course_owners,
  to_regprocedure('public.start_attempt(uuid,uuid,uuid)') is not null
    and pg_get_functiondef('public.record_progress(uuid,uuid,text[],uuid)'::regprocedure)
      like '%needs_review%' as assessment_attempts,
  exists (select from information_schema.columns where table_schema = 'public'
    and table_name = 'courses' and column_name = 'effective_price') as effective_price,
  exists (select from pg_trigger where tgrelid = 'public.profiles'::regclass
    and tgname = 'keep_an_active_admin' and tgenabled <> 'D') as admin_guard;
```

If `refund_events` is `false` although the file was applied, `202612250002` was run after it. Run `202612260001` again, then `202612270001`. If only `legacy_refunds` is `false`, run `202612270001`. If `assessment_attempts` is `false`, run `202612280001`.

Until step 4 is done, the old function still runs on the new database:

- A buyer with an unfinished payment for the same course gets a general `409` at checkout.
- A refund does not remove access, and refund and dispute events are ignored. Do not refund until step 4 is done, here or in Paystack's dashboard.

## 4. Deploy the function

Immediately after the migrations:

```sh
supabase functions deploy auth --remote=firbojtflhjdkhnjvgwd --use-api
```

**Confirm** the flags with `supabase functions deploy --help`. Then **confirm** in the dashboard that "Verify JWT" is off for `auth`, as in `supabase/config.toml`.

Never deploy this function before the migrations. Registration emails, paid checkout, opening any course, the catalogue's price order, all assessments and the admin payment pages would fail. A refund would be accepted by Paystack but not recorded here.

### Assessments and older clients

The new web app starts an attempt on the server. Server-side attempt timing is enforced by default:

- A learner must start an assessment before the timer begins; the server stores the deadline and scores saved drafts if time runs out.
- An older client that submits without starting an attempt is refused with `attempt_not_started` and sees no questions until it starts.
- If you must temporarily support an app installed before this release, you can set `ASSESSMENT_START_REQUIRED=false` and redeploy the function; this reopens the untimed legacy path, so use it only as a short-lived escape hatch.
- An essay-only assessment still shows as *not passed, 0%* and does not hold back a certificate.

## 5. Deploy the web app

The repository is public. Vercel offers free collaboration for public repositories. A fork PR can still need deployment approval, and Hobby is for personal, non-commercial use. Confirm that the website's hosting plan fits the live paid-course service. [Vercel Git deployments](https://vercel.com/docs/git) · [Vercel plans](https://vercel.com/pricing)

Check the PR preview before merging. The same-origin API rewrite in `vercel.json` currently targets the production API. Use a staging deployment and Paystack test credentials for tests that change data. Apply the production migrations and deploy the API before merging a PR that can update the production website automatically.

After merging, confirm in Vercel that the intended merge commit deployed to the production domain. If the deployment is blocked, review the status and build logs in the owning Vercel project.

If the build fails, check the Node.js version from step 1 first.

Do not leave a gap here. The old web app fills in the old default password when an admin adds an instructor, and the new function accepts any password it is sent. **Do not add instructors until the new web app is live**, and reload admin pages that were already open.

## 6. Check the release

### Basics

- [ ] Register with an address you own, confirm it from the email and sign in. Verify the message headers show SPF, DKIM and DMARC pass.
- [ ] Open a published course, and a lesson as an enrolled learner.
- [ ] Upload a profile picture and reload. This tests the `avatars` bucket.
- [ ] As an instructor, submit a course. It must become *pending*, not *published*.
- [ ] As an enrolled learner, start an assessment with a time limit and reload the page. The clock must go on, and the answers must still be there.
- [ ] As an admin, open Orders and Payments. Both fail to load without `202612260001`.
- [ ] Search the function logs for `THROTTLE_UNAVAILABLE`. If it appears, rate limits are off.

### Brand color and support email

The platform primary color is stored in `platform_settings.primary_color`. `schema.sql` now defaults new databases to `#007A4E`, but existing databases keep their stored value unless it is explicitly updated; do not rely on a migration alone.

- [ ] In Admin, Settings, Branding, confirm **Primary color** is `#007A4E`. If it is still `#1B4E9B` or another value, set it to `#007A4E` and save.
- [ ] In Admin, Settings, General, set the **support email**. While it is empty, the Support page shows `info@hamaacademy.com`. **Confirm** that someone reads the address you choose.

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
- [ ] **Refund (required, at least one):** refund a paid order under Admin, Orders. It becomes *refunded* with *Refund pending*, and the learner loses the course. When Paystack settles it, *Refund pending* disappears. If it stays although Paystack's dashboard shows the refund as processed, the event did not arrive or was not matched: see the log lines below.
- [ ] **Refund from the dashboard:** refund a paid order in full in Paystack's dashboard. Once it is settled, the order becomes *refunded* here and the learner loses the course.
- [ ] **Partial refund:** return part of an order in the dashboard. The order stays *completed*, shows *Partly refunded* and asks an admin to check it.

What each status means is in the [API reference](../AUTH_API.md#refund-lifecycle).

### Log lines to search for

Search the function logs after the tests, and from time to time afterwards.

| Text | Meaning | What to do |
| --- | --- | --- |
| `refund_unknown_payment` | A refund event matched no order. Nothing changed | Look up the reference in Paystack. If the refund is for an academy order, the reference assumption below is wrong |
| `webhook_unreadable` | A refund or dispute event had no reference or an unknown name. Nothing changed. The line lists the event's field names, no values | Check the event in Paystack and settle the order by hand |
| `refund_failed` | Paystack could not complete a refund. `accessRestored` says whether access was given back. `refund_failed_after_processed` and `refund_failed_unidentified` also match: those changed nothing | Find the reason in Paystack, then refund again or contact the buyer |
| `duplicate_charge` | A buyer paid for a course they already had | Refund the order, after the check in [step 7](#buyers-who-paid-twice) |

Other lines are `refund_needs_attention`, `refund_partial`, `refund_partial_failed`, `dispute_open`, `dispute_resolved` and `dispute_unknown_payment`.

### Orders that need a decision

Admin, Orders lists these first. Check the payment in Paystack's dashboard, then:

- **Refund overdue**, **refund waiting for the buyer's bank details** or a **contradictory failure:** choose *Mark as refunded (ends access)* or *Mark refund as failed (restores access)*. This changes the academy only; it moves no money. For a pending refund the buttons appear after 14 days. Before that, use the [API route](../AUTH_API.md#post-adminordersidrefundresolve).
- **Failed or partial refund, or dispute:** act in Paystack if needed, then *Dismiss*. A dispute never changes access here, so refund the order or use the API route if the buyer should lose the courses.

### What the code assumes about Paystack

None of this was checked against Paystack: its documentation site could not be reached, and event fields were taken from its public code samples. **Confirm** each in test mode, or with Paystack. The rules are in [`payment-rules.ts`](../supabase/functions/auth/payment-rules.ts).

| Assumption | How to test | If it is wrong |
| --- | --- | --- |
| A second refund fails with a message like "Transaction has been fully reversed" (`alreadyRefunded`) | Refund a paid order in Paystack's dashboard, then under Admin | The status `reversed` is checked as well. If both miss, Admin shows an error and access is not removed |
| An unknown reference returns `transaction_not_found` or "Transaction reference not found" (`unknownTransaction`) | Ask Paystack's verify API for a made-up reference | Buyers with an order that never reached Paystack keep getting `payment_in_progress` |
| Final statuses are `success`, `abandoned`, `failed` and `reversed` (`paymentOutcome`) | Read the status in the tests above | Any other status counts as pending, so the buyer waits |
| A refund or dispute event carries our order reference, in `transaction_reference` or `transaction.reference` | Refund a test order and search for `refund_unknown_payment` and `webhook_unreadable` | Events change nothing. Refunds stay pending and are flagged after 14 days |
| A refund event's `amount` is the refunded amount, not the payment's, and is in kobo | Make a partial refund. *Partly refunded* must show that part | If it is the whole payment, a partial refund removes access. If it is in naira, a full refund shows as partial or stays pending |
| `refund_reference` is present in processed and failed events, the same in repeats and different for each refund | Read two refund events in Paystack's webhook log | Without it, two partial refunds count as one, and a second failure only raises an alert |
| Refunds settle within about 10 business days | Ask Paystack | Orders are flagged as overdue after 14 days, too early or too late |
| Paystack sends an event again after a `500` | Ask Paystack | An event lost to a database error has to be settled by hand |
| `resolution` `declined` means that the buyer's claim was refused | Ask Paystack | Resolved disputes are flagged, or not, the wrong way round |
| Unknown: whether a lost dispute also sends `refund.processed` | Ask Paystack | If it does, access ends by itself. If not, an admin has to end it |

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

First unpublish the person's courses, or give them to someone else: edit the course under Admin, Courses and choose another owner. Then change the role to student under Admin, Users, or use "Remove" on the Instructors page, which also suspends the account. "Remove" is refused while the person owns courses. Changing the role is not, and leaves them as the owner.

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

Decide each one by hand, because access may have been given for another reason, or the refund may have failed: see [the next section](#refunds-never-confirmed) first. Deleting an enrolment also deletes the learner's progress:

```sql
delete from public.enrollments where id in ('<ENROLLMENT_ID>');
```

### Refunds never confirmed

Orders refunded before `202612260001`, or by the old function after it, have no refund status. The academy does not know whether Paystack completed them, and an earlier failure was never recorded. List them:

```sql
select o.id as order_id, p.email, o.total, o.payment_reference, o.created_at
from public.orders o join public.profiles p on p.id = o.user_id
where o.status = 'refunded' and o.refund_status is null
order by o.created_at;
```

Look up each `payment_reference` in Paystack's dashboard:

- **Refund processed:** nothing to do, apart from access left in place (the query above). To record it, send `processed` with a note and `expectedStatus` `null` to the [API route](../AUTH_API.md#post-adminordersidrefundresolve). That does not remove access left in place.
- **Refund failed:** the buyer is still owed the money. Send `failed` with a note and `expectedStatus` `null` to the same route. The order becomes *completed* and the buyer has the courses again, without earlier progress if it was deleted. Then refund it again under Admin, which also removes access that predates `202612250002`.

If Paystack reports one of these refunds as failed later on, Admin, Orders flags the order and nothing else changes. Settle it there in the same way.

### Buyers who paid twice

`202612250002` also flags past duplicate payments. Admin, Orders shows them first. A refund returns the **whole** order and removes every course that this order gave, so check orders with several courses before you refund.

### Admin password

- [ ] Change the password of the admin account whose credential was committed in `supabase/create-admin.sql`. It is still in the git history. Changing it signs out every session of that account.
- [ ] Change it anywhere else the same password is used.
- [ ] If you would rather retire the account, make another confirmed account an admin first. The last active admin cannot be removed.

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
7. Publish the signed `app-release.apk` as a stable release in `Adams-ibr/hama-academy-android`. Keep the asset name unchanged: the website links to `releases/latest/download/app-release.apk`. Include the source commit and SHA-256 digest in the release notes. The public 1.0.0 APK used a debug certificate, so users switching to the production key must uninstall that version first.
8. Confirm `ASSESSMENT_START_REQUIRED=false` is not set in Supabase secrets, so exam start and time limits stay enforced. See [Assessments and older clients](#assessments-and-older-clients).

## 9. Supply the missing content

None of this blocks the release, but visitors can see it.

### Translations

The recent Hausa, Igbo, Yoruba and Pidgin texts were written by machine, including the messages about refunds. Ask a native speaker of each to review `src/lib/i18n/resources/` (`ha.ts`, `ig.ts`, `yo.ts`, `pcm.ts`) against `en.ts`.

### Terms and Privacy

Draft Terms of Service and Privacy Policy texts are now in `src/pages/Legal.tsx`, covering accounts, payments, retention, account deletion and processors. The owner must legally review and approve them (including company details, governing-law wording and any market-specific disclosures) before release; update the "Last updated" date when approved.

### Social links

The footer hides its social icons until their addresses are filled in under `SOCIAL` in `src/components/Footer.tsx`.

## 10. Roll back

**Prefer to roll back only the function and the web app, together, and keep the database.** There are no down migrations, and none of these drops a column or table:

| Migration | Only adds? |
| --- | --- |
| `…0001` | Adds a column, a table, functions and a trigger. Replaces `record_progress` |
| `…0002` | Adds columns and `refund_order`, and fills in `enrollments.order_id` and `orders.duplicate_course_ids`. Replaces `start_order` and `fulfill_order` |
| `…0003` | Adds columns and a trigger, and numbers existing FAQs and assessments. Replaces `save_curriculum` and `record_progress` |
| `…0004` | Adds a bucket, or makes an existing `avatars` bucket public |
| `…0005` | Adds functions and triggers, and **overwrites counts** |
| `…0006` | Replaces `save_curriculum` only |
| `202612260001` | Adds columns, a table and functions. Replaces `refund_order` |
| `202612260002` | Adds a trigger and its function. Replaces `course_forum` |
| `202612270001` | Adds `settle_refund`. Replaces `restore_refunded_order`, `apply_refund_event` and `resolve_refund` |
| `202612270002` | Adds two triggers and their functions |
| `202612280001` | Adds columns, an index and functions. Replaces `record_progress` and `record_attempt` |
| `202612280002` | Adds a column that the database fills in |

The replaced functions keep their signatures, so the old Edge Function can still call them. `record_attempt` has four more parameters, all optional.

To go back, deploy the function from the commit you noted in step 2, and choose the earlier deployment in Vercel (**confirm** how).

What the old function, at `3ce7424`, does on the new database:

- It ignores the new columns. Saving a course works, without the check for other people's changes. Authors still cannot publish by saving, because the database enforces that.
- **The security fixes in the function are gone.** People can register as instructors again, instructors can create published courses, the default password returns, and there are no rate limits.
- Refunds leave access in place again, and refund and dispute events are ignored. Paystack is still told they arrived, so it does not send them again. After you return to the new function, repeat both refund queries in step 7 and check disputes and dashboard refunds from that time in Paystack.
- Assessments are timed only by the learner's device again. Attempts in progress count as used, with a score of 0, until they are submitted, and drafts are not scored. The new web app cannot start an assessment on the old function, so roll both back. **Neither can the new Android app, which cannot be rolled back on phones where it is installed:** its users cannot take assessments until the new function returns. Its catalogue falls back to the old list.
- Refusing to remove the last admin still works, because the database does it, but the message is a general error.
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
