# Hama Academy API reference

The whole API is one Supabase Edge Function, [`supabase/functions/auth/`](supabase/functions/auth/README.md). Despite the name it serves courses, enrolments, payments and admin as well as auth. If this file and [`router.ts`](supabase/functions/auth/router.ts) disagree, the router is right; update this file. The tables below list 89 routes. The router matches 97: those and the 8 [unusable aliases](#unusable-aliases).

## Conventions

- **Base URL:** `https://www.hamaacademy.com/api/auth`. Vercel rewrites it to the function, and every path below is relative to it.
- **Bodies:** JSON in and out, except `POST /courses/media` (multipart).
- **Errors:** an HTTP status with `{ "error": "message" }`. Common ones are `401` not signed in, `403` wrong role or owner, `404`, `409` conflict, `422` invalid input, `429` too many attempts. Some errors add a `code`. The ones a client should act on are `RATE_LIMITED`, `EMAIL_FAILED`, `stale_course`, `USER_OWNS_COURSES`, the [refund decision](#post-adminordersidrefundresolve) codes and the payment codes under [Checkout](#checkout).
- **Ids:** UUIDs, in either letter case. In the course, user, instructor, order, category and assessment routes, an id that is not a UUID is not found: `404`. As a filter, it matches nothing.
- **Auth:** `Authorization: Bearer <token>`. The token comes from `POST /login`. It is opaque, not a JWT, and expires after 30 days. Changing or resetting the password, disabling the account, or promoting it through `POST /admin/instructors` revokes every session.
- **Passwords:** hashed with PBKDF2-SHA256 at 600,000 iterations. Older 100,000-iteration hashes still verify and are rehashed on the next successful sign-in.

| Access | Meaning |
| --- | --- |
| public | No token needed |
| user | Any signed-in, active account |
| instructor | Role `instructor` or `admin` |
| admin | Role `admin` |

The `support` role has the same API access as any other user.

## Account and session

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/register` | public | Create a `student` account and email a confirmation link |
| POST | `/resend-confirmation` | public | Resend that link; needs `email` and `password` |
| POST | `/verify-email` | public | Confirm a new account, or finish an email change, with the emailed `token` |
| POST | `/login` | public | Exchange `email` and `password` for `{ user, token }` |
| POST | `/logout` | public | Revoke the token sent, if any; always `204` |
| POST | `/forgot-password` | public | Email a reset link; same response whether or not the account exists |
| POST | `/reset-password` | public | Set a new `password` with the emailed `token` |
| GET | `/me` | user | Current user |
| PATCH | `/profile` | user | Update the user's own profile fields |
| POST | `/change-password` | user | Needs `currentPassword` and `newPassword`; signs out every session |
| POST | `/me/email` | user | Ask to change email; needs `newEmail` and `password` |
| POST | `/me/avatar` | user | Upload a PNG, JPEG, WebP or GIF as a base64 `dataUrl`, 2 MB maximum; the file magic bytes must match the declared type |
| GET | `/me/preferences` | user | Notification, privacy and language preferences |
| PUT | `/me/preferences` | user | Update those preferences |
| GET | `/me/sessions` | user | The user's latest 50 sessions |
| POST | `/me/sessions/revoke` | user | Sign out every session except the current one |
| DELETE | `/account` | user | Requires the current `password`; close the account; `204`, or `400`/`409`/`422` as below |

**Register.** `POST /register` takes `{ name, email, password }` and returns `201` with `{ "user": { ... }, "pendingConfirmation": true }` and **no token**. Any `role` sent is ignored: only an admin can make someone an instructor. Passwords need at least 8 characters. `409` means the email is taken. `503` with `EMAIL_FAILED` means the account exists but the email was not sent: use `/resend-confirmation`.

**Log in.** `401` covers an unknown email and a wrong password, whatever the state of the account. Only with the right password does login answer `403`, for an unconfirmed or a disabled account.

**Resend.** `/resend-confirmation` returns `200` with the same message during the email cooldown below, without sending anything; the link already sent keeps working. Wrong credentials, a disabled account and an already confirmed one all return `400`. `503` with `EMAIL_FAILED` means nothing was sent and it can be retried at once.

**Change email.** `/me/email` returns `{ message, email, pendingEmail }`. `email` is still the current address: it stays in force, for signing in too, until the link sent to `pendingEmail` is opened. Errors are `400` for a wrong password, `409` if another account has the address, and `503` with `EMAIL_FAILED`. `/verify-email` then switches the address and cancels any unused reset link. It returns `409` if another account took the address in the meantime, and `400` for an invalid or expired link.

**Delete account.** `DELETE /account` requires a JSON body `{ "password": "current password" }`. A missing or non-string password returns `422`, a wrong password returns `400`, and the password check shares the login failure limits. On success it returns `204`. `409` with `USER_OWNS_COURSES` means the user still owns courses, which an admin must first give to someone else. `409` without a `code` means this is the [last active admin](#users-and-the-last-admin).

If the account has no orders it is hard-deleted. If it has any order (including free or unpaid orders), the financial and audit records are kept: the profile is retained as an inactive, unconfirmed anonymised account with email `deleted-<id>@deleted.hamaacademy.invalid`, the personal profile fields, password, tokens and avatar cleared, and private non-financial rows (enrolments, certificates, cart/wishlist, reviews, assessment attempts, submissions, notifications, preferences, messages, discussions and sessions) removed. Orders, order items, refund and dispute data remain, and the old avatar object is removed from storage where present. The same rules apply to admin deletion under `DELETE /admin/users/:id`.

Emailed links are valid for 24 hours. If sending fails, the previously stored link stays valid instead of being replaced.

### Rate limits

| Applies to | Limit | When exceeded |
| --- | --- | --- |
| Password checks: `/login`, `/resend-confirmation`, `/change-password`, `/me/email`, `/account` | 10 failures in 15 minutes for one IP address and email, counted together | `429` |
| The same checks, for one email from any address | 20 failures in 15 minutes | Each check waits 2 seconds; never blocked |
| The same checks, for one IP address across accounts | 50 failures in 15 minutes | `429` |
| `/forgot-password` | 20 requests an hour for one IP address | `429` |
| `/register` | 60 an hour for one IP address | `429` |
| `/me/email` | 5 emails sent an hour for one account. Refused and failed requests do not count | `429` |
| Emailed links, per type and recipient | One every 2 minutes and 5 an hour | `/me/email`: `429`. `/register`, `/resend-confirmation` and `/forgot-password`: the normal answer, but no email |

A correct password clears the failures. A `429` has a `Retry-After` header in seconds and this body:

```json
{ "error": "Too many attempts. Try again in 15 minute(s).", "code": "RATE_LIMITED", "retryAfter": 900 }
```

`retryAfter` is the time left on the limit. For `/me/email` it is the longest wait among the limits that would refuse the next request.

IP limits are skipped when no request header holds a valid address, and every limit is skipped when its counter in the database is unavailable. IPv6 addresses are grouped by /64.

### User object

```json
{
  "id": "uuid",
  "name": "Jane Doe",
  "email": "jane@example.com",
  "role": "student",
  "avatar": "https://...",
  "title": "Learner",
  "bio": "Short bio",
  "skills": ["Python"],
  "headline": "Headline",
  "website": "https://...",
  "studentCount": 0,
  "courseCount": 0,
  "rating": 0,
  "isActive": true,
  "joinedAt": "2026-01-15T10:00:00.000Z"
}
```

`avatar`, `title`, `bio`, `headline` and `website` can be missing.

## Catalogue

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/courses` | public | Published courses. Query: `category` (slug), `search`, `instructor`, `path`, `featured`, `trending`, and the paging and filters [below](#paging-the-catalogue). With `slug`, one course with its outline and reviews, but no lesson content |
| GET | `/courses/list` | public | Alias of `/courses` |
| GET | `/categories` | public | All categories |
| GET | `/instructors` | public | Active instructors, by student count |
| GET | `/editorial` | public | Plans, learning paths, testimonials, published blog posts and catalogue totals |
| GET | `/settings` | public | Platform name, branding, currency and Paystack public key |
| GET | `/verify-certificate/:idOrCode` | public | Look up a certificate by id or verification code |

### Paging the catalogue

`GET /courses` returns `courses`, `total` (matches on all pages) and `hasMore`. Without the parameters below it returns the newest 100, as before.

| Parameter | Values |
| --- | --- |
| `limit` | 1 to 100; 100 if missing |
| `offset` | Courses to skip. Past the end, `courses` is empty and `total` is missing |
| `level` | `Beginner`, `Intermediate` or `Advanced` |
| `price` | `free`, `paid` or `discount`, by the price after any discount |
| `certificate` | `true` for courses with a certificate |
| `sort` | `popular`, `rating`, `new`, `price-asc` or `price-desc`. Otherwise newest first |

A course published between two requests moves the pages along, so a client should drop repeated ids. `search` matches its text literally in the title, subtitle and description.

## Learning

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/courses/:id/full` | user: enrolled, owner or admin | A course of any status with lesson content; uploaded media links last one hour |
| GET | `/me/enrollments` | user | The user's enrolments, with course summaries |
| POST | `/me/enrollments` | user | Enrol in a free course by `courseId`; paid courses return `409` |
| PATCH | `/me/enrollments/:courseId` | user, enrolled | Save `completedLessons` and `currentLessonId`; lessons already completed stay completed |
| GET | `/me/assessments` | user | Assessments for enrolled courses, with best score and the attempt in progress |
| GET | `/me/assessments/:id` | user, enrolled | One assessment, without answers. Does not start it |
| POST | `/me/assessments/:id/start` | user, enrolled | Start an attempt, or return the one in progress; see [below](#taking-an-assessment) |
| PUT | `/me/assessments/:id/attempt/draft` | user, enrolled | Save the `answers` so far for `attemptId` |
| POST | `/me/assessments/:id/attempt` | user, enrolled | Submit `answers` for `attemptId`, or `fromDraft: true`, get the graded result |
| GET | `/me/assignments` | user | Assignments for the user's courses |
| POST | `/me/assignments` | user, enrolled | `action: "submit"` with `assignmentId` and `text` or `link` |
| GET | `/me/certificates` | user | The user's certificates |
| GET | `/me/lists` | user | Cart and wishlist |
| POST | `/me/lists` | user | Add or remove a course: `list` (`cart` or `wishlist`), `courseId`, `add` |

Unpublishing a course stops new enrolments. People already enrolled can still open it, save progress, take its assessments and earn its certificate. `/courses/:id/full` returns `403` to anyone who is not enrolled, the owner or an admin. Its `assessments` list is always empty: use `/me/assessments`.

A completed enrolment stays completed when lessons are added to the course later.

### Taking an assessment

`POST …/start` returns `assessment` with its `questions` and `attempt`: `id`, `startedAt`, `deadline`, `remainingSeconds` and the saved `answers`. `deadline` and `remainingSeconds` are `null` without a time limit. A client should count down from `remainingSeconds`, because the device's clock can be wrong. Starting again, also on another device, returns the same attempt with the time that is left.

**To resume, send the known `attemptId`.** Then nothing new is started: if that attempt has ended, the reply is `409` with its `result`, if it was scored. Start without `attemptId` only when the learner asks for a new attempt.

- **An attempt is used when it starts**, except that `attemptCount` leaves out the one in progress. An attempt without a time limit stays open until it is submitted.
- A submission is accepted until 30 seconds after the deadline. After that **the last draft is scored** as if it had been submitted, and the result has `fromDraft: true`. Without a draft the attempt has expired: score 0, not passed, and used. Late answers are then stored but not scored. This happens at the next request that reads the learner's attempts, not at the deadline itself.
- `PUT …/attempt/draft` replaces the draft, up to the same 30 seconds after the deadline. The last device to write wins, so one without changes should not write. Drafts give no score back.
- `fromDraft: true` instead of `answers` submits the stored draft once the deadline has passed. A device whose clock runs out without newer answers should use it, so that it cannot replace the answers from another device.
- Submitting the same `attemptId` again returns the stored result.
- `timedOut` on an assessment is set when the learner's latest attempt ended without being handed in: `scored` says whether a draft was scored, and `score` is `null` if not, or if it awaits review. Otherwise it is `null`.
- **Starting is required by default.** A submit without `attemptId` is refused with `attempt_not_started`, and `GET /me/assessments/:id` has no `questions` until the attempt has started (`questionCount` is always there). Set `ASSESSMENT_START_REQUIRED=false` only while older clients that submit without starting are still supported; that restores the legacy behaviour and removes the time-limit guarantee.

| Status | `code` | Meaning |
| --- | --- | --- |
| `409` | `attempts_used` | No attempts left |
| `409` | `attempt_expired` | The time was over. Has the `result` if a draft was scored. Sending it again does not help |
| `409` | `attempt_submitted` | On start with `attemptId`: already submitted. Has the `result` |
| `409` | `attempt_ended` | On saving a draft: the attempt is submitted or over |
| `409` | `attempt_running` | On `fromDraft`: before the deadline, or there is no draft |
| `413` | `answers_too_large` | A draft over 100,000 characters |
| `409` | `attempt_not_started` | Unknown `attemptId`, or a start is required |
| `422` | none | The assessment has no questions |

**Essays are never graded**, and nobody but the learner sees them in the product. In a mixed assessment the score covers the other questions only. An assessment with only essays, at least one of them written, is stored with `awaitingReview: true`, `passed: false` and `total: 0`. It does not hold back the certificate. If every essay is blank, it counts as not passed.

An assessment without questions can be saved but not taken, and does not hold back the certificate.

## Messages and notifications

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/me/forum` | user | Discussions in the user's courses; see below |
| POST | `/me/forum` | user, course member | `action: "post"` with `courseId`, `title`, `body`, or `"reply"` with `discussionId`, `body` |
| GET | `/me/messages` | user | Contacts; with `?peer=:userId`, that conversation, which is marked read |
| POST | `/me/messages` | user | Send `text` to `peer`, who must share a course as student or instructor |
| GET | `/me/announcements` | user | Latest 20 platform-wide announcements |
| GET | `/me/notifications` | user | Latest 50 notifications |
| POST | `/me/notifications/read` | user | Mark all notifications read |

The forum covers every course the user is enrolled in, published or not. A course's owner has it once the course is published or has an enrolled learner, and keeps it if the course is then unpublished while learners remain. Posting to any other course returns `422`.

## Checkout

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/checkout` | user | Order `courseIds`, or resume an unfinished payment for them. Send `mobile: true` from the app |
| POST | `/checkout/verify` | user | Check the user's own payment by `reference` and create the enrolments |
| POST | `/webhook/paystack` | public, signed | Paystack's payment, refund and dispute events; see [below](#post-webhookpaystack) |
| GET | `/me/orders` | user | The user's orders |

A client should branch on `code` where there is one, and otherwise on the status.

### `POST /checkout`

If the user has a pending paid order for any of the courses, the server asks Paystack about it before creating another.

| Status | `code` | Meaning |
| --- | --- | --- |
| `201` | | New order. Send the user to `authorizationUrl`; keep `reference` |
| `200` with `resumed: true` | | The same courses and total are already waiting for payment. Same fields as `201`, for the existing order |
| `200` with `order` and `enrollments` | | Nothing to pay: the order was free, or the earlier payment had gone through |
| `409` | `payment_in_progress` | An earlier payment may still complete, or Paystack could not be asked. Usually includes its `reference`, and `authorizationUrl` when known |
| `409` | none | Already enrolled, a course is not published, or `PAYSTACK_SECRET_KEY` is not set |
| `422` | none | `courseIds` is missing or empty |
| `502` | none | Paystack refused or could not be reached. The user can try again |

When an earlier payment turns out to be paid, finishing it can also return `payment_mismatch` or `payment_not_finalized`, as below. An order is marked `failed` and replaced if Paystack reports it as failed, reversed or unknown, or as abandoned when it is over 30 minutes old or for a different cart. If the buyer still pays it from an open tab, it is completed.

### `POST /checkout/verify`

| Status | `code` | Meaning |
| --- | --- | --- |
| `200` | | Paid: `order` and `enrollments`. `order.needsRefund` is `true` if the user already had one of the courses |
| `202` | `payment_pending` | Not confirmed yet, for example a bank transfer. `status` is `pending` and `enrollments` is empty. Check again later |
| `409` | `payment_abandoned` | The user left without paying. Includes `authorizationUrl` if the page can be reopened |
| `409` | `payment_failed` | Declined. The order stays open in case Paystack accepts another try on the same page |
| `409` | `payment_reversed` | Paystack reversed the payment |
| `409` | `order_refunded` | The order was refunded |
| `400` | `payment_mismatch` | The amount, currency or reference does not match the order. Not completed; logged |
| `503` | `payment_not_finalized` | Paid, but saving the enrolments failed. Verify again |
| `404` | none | The user has no order with that `reference` |
| `422` | none | `reference` is missing |
| `502` | none | Paystack could not be reached or does not know the reference |

A Paystack status the server does not recognise counts as pending.

### `POST /webhook/paystack`

Returns `401` unless `x-paystack-signature` is valid. Otherwise it returns `200` with `{ "received": true }`, also for events it does not use. A database error returns `500`, so that Paystack sends the event again. A `charge.success` can also return `payment_mismatch` or `payment_not_finalized`, as above.

| Event | Effect |
| --- | --- |
| `charge.success` | Completes a `pending` or `failed` order and creates its enrolments. Ignored for a refunded order |
| `refund.pending`, `refund.processing`, `refund.needs-attention`, `refund.processed`, `refund.failed` | See [Refund lifecycle](#refund-lifecycle) |
| `charge.dispute.create`, `charge.dispute.remind`, `charge.dispute.resolve` | Recorded in the order's `disputes`. Never changes access |

Refund and dispute events find the order by `transaction_reference`, or else `transaction.reference`, which must be the order's payment reference. One that matches no order changes nothing and is logged as `refund_unknown_payment` or `dispute_unknown_payment`. One without a reference, or of a kind the server does not know, is logged as `webhook_unreadable`. Repeated events are applied once.

## Teaching

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/me/courses` | user | Courses where the user is the instructor; empty for others |
| POST | `/me/courses` | instructor | Create a course owned by the caller; `201` |
| GET | `/me/courses/:id/full` | user, owner or admin | Course with all content and answers, for editing |
| PUT | `/me/courses/:id/content` | instructor, owner or admin | Save the complete draft: `sections`, `assessments`, `objectives`, `requirements`, `faqs`, all required. Items left out of a list are removed. Course fields such as `title`, `price` and `status` are optional |
| POST | `/courses/media?courseId=:id` | instructor, owner or admin | Upload multipart `file`: PNG/JPEG/WebP/GIF or PDF up to 20 MB, MP4/WebM/QuickTime/Ogg video up to 100 MB. Magic bytes must match the declared type; SVG and other types return `415` |
| POST | `/courses/thumbnail?courseId=:id` | instructor, owner or admin | Upload a public PNG/JPEG/WebP course cover image, up to 5 MB; Course Studio converts uploads to 16:9 WebP first |
| POST | `/me/teaching/status` | instructor, owner | Set a course `id` to `status` `draft` or `pending`; returns the caller's courses |
| GET | `/me/teaching/report` | instructor | Students and monthly sales for the caller's courses |
| GET | `/me/teaching/assignments` | instructor | Assignments and submissions for the caller's courses |
| POST | `/me/teaching/assignments` | instructor, owner | `action: "create"` with `courseId`, `title`, `description`, `deadline`, `points`, or `"grade"` with `submissionId`, `grade`, `feedback` |

**Only admins publish.** When an instructor sends `status` `published` or `approved` to `POST /me/courses` or `PUT /me/courses/:id/content`, it is stored as `pending`. Once an admin has published or approved a course, its author can still save content, but the status does not change, and `POST /me/teaching/status` returns `409`. That route returns `404` for a course the caller does not own, even to an admin.

**Saving content.** `/me/courses/:id/full` and `/admin/courses/:id/full` return the course with a `revision`. Send it back with the save:

- `200` returns the saved course with the next `revision`. Use that one for the next save.
- `409` with `stale_course` means the course changed since it was loaded. Reload before saving. Repeating the same save after a lost response is accepted.
- `422` means invalid content or prices, or that an assessment with attempts was left out. Those cannot be deleted.

`previewVideo` is an optional HTTPS video URL. Course Studio can upload a 16:9 MP4/WebM/QuickTime/Ogg file through `POST /courses/media`; the server stores the permanent course-media path and returns a one-hour signed playback URL in course responses. Published preview videos are playable from the course card and course page before enrolment.

`revision` is optional so that older clients keep working, but without it a save overwrites other people's changes.

## Admin

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/admin/users` | admin | List users. Query: `search` (name, email), `role`, `status`, `page`, `perPage` |
| POST | `/admin/users` | admin | Create a pre-confirmed user with any role |
| PATCH | `/admin/users/:id` | admin | Update a user, including role and active state |
| DELETE | `/admin/users/:id` | admin | Delete a user; users with orders are anonymised and retained with their financial records; `409` if they own courses or are the last active admin |
| GET | `/admin/instructors` | admin | Ids and names of the accounts that can own a course: active, confirmed instructors and admins |
| GET | `/admin/instructors/detailed` | admin | Accounts with role `instructor`, suspended ones included, with profile and statistics. Query: `search` (name, email, title), `status` |
| POST | `/admin/instructors` | admin | Create an instructor, or promote the account with that email; see below |
| PATCH | `/admin/instructors/:id` | admin | Update an instructor's profile or active state; only for role `instructor` |
| DELETE | `/admin/instructors/:id` | admin | Demote to `student` and deactivate; only for role `instructor`. Nothing is deleted |
| GET | `/admin/courses` | admin | List courses. Query: `search` (title, slug), `status`, `category`, `page`, `perPage`. `counts` has `all`, `published`, `pending` and `draft`, whatever the query |
| POST | `/admin/courses` | admin | Create a course for the owner in `instructorId` |
| PATCH | `/admin/courses/:id` | admin | Update course fields, including status and owner (`instructorId`) |
| DELETE | `/admin/courses/:id` | admin | Delete a course; `409` if it has orders, including free ones, or assessment attempts |
| GET | `/admin/courses/:id/full` | admin | Any course with all content |
| PUT | `/admin/courses/:id/content` | admin | Same as `/me/courses/:id/content`, for any course and with any status |
| GET | `/admin/categories` | admin | List categories |
| POST | `/admin/categories` | admin | Create a category |
| PATCH | `/admin/categories/:id` | admin | Update a category |
| DELETE | `/admin/categories/:id` | admin | Delete a category; `409` if it has courses |
| GET | `/admin/enrollments` | admin | Latest 100 enrolments |
| GET | `/admin/certificates` | admin | Latest 100 certificates |
| GET | `/admin/assessment-attempts` | admin | Latest 500 assessment attempts |
| GET | `/admin/orders` | admin | Every order with a refund to make or follow up, or a payment to check, then the rest of the latest 100 |
| POST | `/admin/orders/:id/refund` | admin | Refund a completed paid order through Paystack and remove the access it gave |
| POST | `/admin/orders/:id/refund/resolve` | admin | Record by hand how a refund or dispute ended: `outcome` and `note` |
| GET | `/admin/payments` | admin | Revenue summary and the 5 latest orders |
| GET | `/admin/announcements` | admin | Latest 50 announcements |
| POST | `/admin/announcements` | admin | Post an announcement and notify every user; `422` if `courseId` is sent and is not a course |
| DELETE | `/admin/announcements/:id` | admin | Delete an announcement; `404` if there is none with that id |
| GET | `/admin/reports` | admin | Platform totals |
| GET | `/admin/analytics` | admin | Monthly trends |
| GET | `/admin/settings` | admin | Platform settings |
| PUT | `/admin/settings` | admin | Update platform settings |

In the three searches, the text is matched literally and in any letter case, anywhere in those fields. Only the first 100 characters count, control characters are dropped, and `*` matches any one character. Invalid `role` and `status` filter values on `/admin/users`, invalid `status` on `/admin/courses` and `/admin/instructors/detailed`, and invalid `category` values are ignored or match nothing instead of producing a database error.

### Users and the last admin

The academy always keeps one admin who is active and has a confirmed email. A change that would demote, suspend or delete the last one returns `409`. The database enforces this, also when two admins act at the same time. Admins get `400` if they suspend, demote or delete their own account under `/admin/users`.

Deleting a user who owns courses returns `409` with `USER_OWNS_COURSES`. Give the courses to someone else first with `PATCH /admin/courses/:id`. Changing the role of such an instructor or admin to `student` or `support` with `PATCH /admin/users/:id` is refused in the same way. Suspending them is allowed, here and under `/admin/instructors/:id`: the account is signed out and keeps its courses. The database enforces this, also when a course is assigned at the same moment. Admin deletion requires no password; accounts with orders are anonymised and retained as described under [Delete account](#account-and-session).

### Course owners

`instructorId` must be an active, confirmed instructor or admin, or the request returns `422`. The database also refuses an owner with another role. A `PATCH` that repeats the current owner is always accepted, even if that account is now suspended. A `categoryId` that is not a UUID also returns `422`.

### Course slugs

A new course gets the `slug` sent, or else one made from its title. Accents are dropped and `ɓ ɗ ƙ ƴ` become `b d k y`, so *Ẹ̀kọ́ Ìṣirò* gives `eko-isiro`. A title that leaves fewer than two characters, or no letter, such as one in Ajami, gives `course-` and 8 random characters. A slug that is taken gets a suffix. Later changes to the title do not change the slug. A new category gets its slug in the same way, starting with `category-` if its name has no usable letters.

### Changing or removing an instructor

`PATCH` and `DELETE` on `/admin/instructors/:id` never touch other accounts:

| Status | Meaning |
| --- | --- |
| `200` | `PATCH` returns `{ instructor }`, `DELETE` returns `{ ok, profile }` |
| `404` | No such account |
| `409` | The account is not an instructor; manage it under Users |
| `409` with `USER_OWNS_COURSES` | `DELETE` only: they still own courses |
| `422` | `PATCH` only: the name is blank or there is nothing to update |

### Creating an instructor

`POST /admin/instructors` needs `name` and `email`. `title`, `headline`, `bio`, `skills` and `password` (at least 8 characters) are optional. It returns `200` with `{ instructor, setupEmailSent, promoted? }`.

| Email belongs to | Result |
| --- | --- |
| Nobody, `password` sent | Created with that password. `setupEmailSent` is `false` because none is needed |
| Nobody, no `password` | Created without a usable password and emailed a link to set one |
| A student, or an instructor who never confirmed the email | `promoted: true`. The old password and all sessions stop working and a link to set a new password is emailed. Any `password` sent is ignored |
| An admin or support account | `409` |
| A suspended account | `409`; reactivate it under Users first |
| A confirmed instructor | `409` |

A further `409` means the account changed while it was being promoted. If `setupEmailSent` is `false` and a link was needed, the person can use "Forgot password".

### Refunding an order

`POST /admin/orders/:id/refund` always asks Paystack for the whole order. Once Paystack accepts, the order becomes `refunded` with `refundStatus` `pending`, and the enrolments it created are removed at once. If another completed order of the same buyer covers a course, that enrolment is kept and moved to the other order. Certificates and assessment attempts are kept.

| Status | Meaning |
| --- | --- |
| `200` | Accepted, or finished after an earlier attempt that Paystack had already accepted. Returns `{ order }` with its `refundStatus`, normally `pending` |
| `404` | No such order |
| `409` | Already refunded, not completed, or free |
| `500` | Paystack accepted the refund but access was not removed. Send the request again to finish |
| `502` | Paystack refused, could not be reached, or had already failed the refund. Access was not removed |
| `503` | The order has no payment reference, or `PAYSTACK_SECRET_KEY` is not set |

### Refund lifecycle

Accepting a refund does not settle it. Only a Paystack event or an admin's decision does. Refunds made in Paystack's dashboard arrive as the same events.

| `refundStatus` | Meaning | Access |
| --- | --- | --- |
| missing | No refund known, or the order was refunded before migration `202612260001` | |
| `pending` | Accepted, not settled | Already removed if requested here. Unchanged if made in the dashboard |
| `needs_attention` | Paystack waits for the buyer's bank details, or the failure of an old refund needs a decision; see below | Unchanged |
| `partial` | Part of the amount was returned. The order stays `completed` | Unchanged |
| `processed` | The full amount was returned. The order is `refunded` | Removed, whoever made the refund |
| `failed` | Nothing was returned. The order is `completed` | Given back if the refund had removed it |

- **Partial refunds** add up. When settled refunds reach the order total, the order becomes `processed`. A settled refund without a usable amount in naira counts as zero. An order whose access was already removed stays `pending` until the full amount is settled.
- **After a failure** the buyer has every course on the order again, with the progress saved when access was removed. An enrolment made in the meantime is kept and merged. The order can be refunded again.
- **Refunds from before migration `202612260001`** kept no record of the access they removed. If one fails, access is not given back automatically: the order stays `refunded` with `refundStatus` `needs_attention`, `refundFailedReason` says why, and `refund_failed_needs_review` is logged. An admin settles it with the [resolve route](#post-adminordersidrefundresolve). `failed` enrols the buyer again, without the earlier progress.
- **Conflicts.** A failure that arrives after the refund was settled, or that cannot be told from a repeat, does not change access. It sets `refundAlert` to `failed_after_processed` or `failed_unidentified`.
- **An unfinished order** that is fully refunded also becomes `refunded`, so a late `charge.success` does not open the course.

### `POST /admin/orders/:id/refund/resolve`

For what the events do not settle. Check the payment in Paystack's dashboard first: this route changes the academy only and does not contact Paystack. The body has these fields:

| Field | Meaning |
| --- | --- |
| `outcome` | Required; see below |
| `note` | Required, up to 1000 characters. Kept in `refundNotes` |
| `expectedStatus` | Required. The order's `refundStatus` as you saw it, or `null` if it had none |
| `override` | Optional. `true` reverses an earlier admin decision, or a settled refund that Paystack later reported as failed |

| `outcome` | Effect |
| --- | --- |
| `processed` | The money was returned. The order becomes `refunded` and its access is removed |
| `failed` | It was not returned. A refunded order becomes `completed` and its access is given back. If Paystack's events reported the full amount as returned, this needs `override: true` and a `refundAlert` of `failed_after_processed`, which dismissing removes |
| `dismissed` | Seen. Only clears the flag |

| Status | Meaning |
| --- | --- |
| `200` | `{ order }` with `id`, `status`, `refundStatus`, `needsAttention` and `refundNotes` |
| `404` | No such order |
| `409` with `REFUND_STATE_CHANGED` | `refundStatus` is no longer `expectedStatus`. Load the order again |
| `409` with `REFUND_SETTLED` | `failed` was sent, but Paystack reported the full amount as returned. `override: true` is accepted only while `refundAlert` is `failed_after_processed` |
| `409` with `REFUND_ALREADY_RESOLVED` | An admin already recorded the opposite outcome, and nothing has changed since. Send `override: true` to reverse it |
| `409` | The order has no refund or dispute, or `dismissed` was sent while the refund is `pending` or `needs_attention` |
| `422` | `outcome` or `note` is invalid, or `expectedStatus` is missing |

A decision clears the order's flags until the next event that changes something.

### Order fields

`/admin/orders` adds these to each order. The user's own `/me/orders` does not have them.

| Field | Meaning |
| --- | --- |
| `needsRefund`, `duplicateCourseIds` | The buyer already had these paid courses when the order completed. `needsRefund` is `true` while such an order is `completed` |
| `needsAttention` | An admin should check the payment in Paystack; see below |
| `refundStatus` | See [Refund lifecycle](#refund-lifecycle) |
| `refundRequestedAt` | When it was last requested through this API. Missing for refunds made in the dashboard |
| `refundReference` | The reference in the latest settled or failed refund event |
| `refundFailedReason` | One of two fixed texts, for a failed refund and for one that needs a decision. Removed once an admin records an outcome. Both point to Paystack's dashboard, which has the actual reason |
| `refundAccessRestored` | `true` if a refund failed and access was given back |
| `refundOverdue` | `true` if `refundStatus` has been `pending` for more than 14 days |
| `refundAlert` | `failed_after_processed` or `failed_unidentified` |
| `refundedAmount` | Naira returned by settled refund events. An admin's `processed` decision does not add to it |
| `refundNotes` | Admin decisions, oldest first: `at`, `by` (admin id), `outcome`, `note` |
| `disputes` | Each with `id`, `status` (`open` or `resolved`) and Paystack's `resolution`, if any |

`needsAttention` is `true` for an overdue refund, for `failed`, `partial` and `needs_attention`, for any `refundAlert`, for an open dispute, and for a resolved dispute on a `completed` order unless its `resolution` is `declined` (the buyer's claim was refused). An admin's decision hides all of these except an overdue refund.

### Revenue and payouts

Gross revenue is everything collected, including orders refunded since. Refunds are the totals of `refunded` orders plus the `refundedAmount` of `completed` ones, and net is gross minus refunds. A `completed` order whose `refundedAmount` reaches its total counts in full: an admin recorded that the money was not returned. `/admin/payments` calls them `grossRevenue`, `netRevenue` and `refunds`; `/admin/reports` and `/admin/analytics` use `revenue.gross`, `revenue.net` and `revenue.refunds`. Monthly figures and `byMethod` count completed orders only, after partial refunds.

Instructor payouts are the sum, over the items of completed orders, of the price times the share stored with that sale. Partial refunds are not subtracted, because nothing records which item they were for. Changing the `instructorShare` setting affects new orders only. They are `instructorPayouts` in `/admin/payments` and `revenue.payouts` in `/admin/reports`. `instructorShare` in `/admin/payments` is the current setting, not the rate behind the payouts.

`/admin/payments` also returns these counts:

| Field | Orders counted |
| --- | --- |
| `orderCount`, `completedCount`, `refundedCount` | All, `completed`, `refunded` |
| `needsRefundCount` | `needsRefund` |
| `refundPendingCount` | `refundStatus` `pending`, overdue ones included |
| `refundOverdueCount` | `refundOverdue` |
| `refundFailedCount` | `refundStatus` `failed` and not yet dealt with |
| `needsAttentionCount` | `needsAttention` |

### Unusable aliases

The router also matches `PATCH` and `DELETE` on `/admin/users`, `/admin/users/remove`, `/admin/courses` and `/admin/courses/remove`. The handlers take the id from the last path segment, so these always return `404`. Use the `/:id` routes.
