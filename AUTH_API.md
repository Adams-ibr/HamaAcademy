# Hama Academy API reference

The whole API is one Supabase Edge Function, [`supabase/functions/auth/`](supabase/functions/auth/README.md). Despite the name it serves courses, enrolments, payments and admin as well as auth. If this file and [`router.ts`](supabase/functions/auth/router.ts) disagree, the router is right; update this file.

## Conventions

- **Base URL:** `https://www.hamaacademy.com/api/auth`. Vercel rewrites it to the function, and every path below is relative to it.
- **Bodies:** JSON in and out, except `POST /courses/media` (multipart).
- **Errors:** an HTTP status with `{ "error": "message" }`. Common ones are `401` not signed in, `403` wrong role or owner, `404`, `409` conflict, `422` invalid input, `429` too many attempts. Some errors add a `code`. The ones a client should act on are `RATE_LIMITED`, `EMAIL_FAILED`, `stale_course` and the payment codes under [Checkout](#checkout).
- **Auth:** `Authorization: Bearer <token>`. The token comes from `POST /login`. It is opaque, not a JWT, and expires after 30 days. Changing or resetting the password, disabling the account, or promoting it through `POST /admin/instructors` revokes every session.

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
| POST | `/me/avatar` | user | Upload a PNG, JPEG, WebP or GIF as a base64 `dataUrl`, 2 MB maximum |
| GET | `/me/preferences` | user | Notification, privacy and language preferences |
| PUT | `/me/preferences` | user | Update those preferences |
| GET | `/me/sessions` | user | The user's latest 50 sessions |
| POST | `/me/sessions/revoke` | user | Sign out every session except the current one |
| DELETE | `/account` | user | Permanently delete the account and its orders; `204`, or `400` if it owns courses |

**Register.** `POST /register` takes `{ name, email, password }` and returns `201` with `{ "user": { ... }, "pendingConfirmation": true }` and **no token**. Any `role` sent is ignored: only an admin can make someone an instructor. Passwords need at least 8 characters. `409` means the email is taken. `503` with `EMAIL_FAILED` means the account exists but the email was not sent: use `/resend-confirmation`.

**Log in.** `401` covers an unknown email and a wrong password, whatever the state of the account. Only with the right password does login answer `403`, for an unconfirmed or a disabled account.

**Resend.** `/resend-confirmation` returns `200` with the same message during the email cooldown below, without sending anything; the link already sent keeps working. Wrong credentials, a disabled account and an already confirmed one all return `400`. `503` with `EMAIL_FAILED` means nothing was sent and it can be retried at once.

**Change email.** `/me/email` returns `{ message, email, pendingEmail }`. `email` is still the current address: it stays in force, for signing in too, until the link sent to `pendingEmail` is opened. Errors are `400` for a wrong password, `409` if another account has the address, and `503` with `EMAIL_FAILED`. `/verify-email` then switches the address and cancels any unused reset link. It returns `409` if another account took the address in the meantime, and `400` for an invalid or expired link.

Emailed links are valid for 24 hours.

### Rate limits

| Applies to | Limit | When exceeded |
| --- | --- | --- |
| Password checks: `/login`, `/resend-confirmation`, `/change-password`, `/me/email` | 10 failures in 15 minutes for one IP address and email, counted together | `429` |
| The same checks, for one email from any address | 20 failures in 15 minutes | Each check waits 2 seconds; never blocked |
| `/register` | 60 an hour for one IP address | `429` |
| `/me/email` | 5 requests an hour for one account | `429` |
| Emailed links, per type and recipient | One every 2 minutes and 5 an hour | `/me/email`: `429`. `/register`, `/resend-confirmation` and `/forgot-password`: the normal answer, but no email |

A correct password clears the failures. A `429` has a `Retry-After` header in seconds and this body:

```json
{ "error": "Too many attempts. Try again in 15 minute(s).", "code": "RATE_LIMITED", "retryAfter": 900 }
```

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
| GET | `/courses` | public | Published courses. Query: `category`, `search`, `instructor`, `path`, `featured`, `trending`, `limit` (max 100). With `slug`, one course with its outline and reviews, but no lesson content |
| GET | `/courses/list` | public | Alias of `/courses` |
| GET | `/categories` | public | All categories |
| GET | `/instructors` | public | Active instructors, by student count |
| GET | `/editorial` | public | Plans, learning paths, testimonials, published blog posts and catalogue totals |
| GET | `/settings` | public | Platform name, branding, currency and Paystack public key |
| GET | `/verify-certificate/:idOrCode` | public | Look up a certificate by id or verification code |

## Learning

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/courses/:id/full` | user: enrolled, owner or admin | A course of any status with lesson content; uploaded media links last one hour |
| GET | `/me/enrollments` | user | The user's enrolments, with course summaries |
| POST | `/me/enrollments` | user | Enrol in a free course by `courseId`; paid courses return `409` |
| PATCH | `/me/enrollments/:courseId` | user, enrolled | Save `completedLessons` and `currentLessonId`; lessons already completed stay completed |
| GET | `/me/assessments` | user | Assessments for enrolled courses, with best score |
| GET | `/me/assessments/:id` | user, enrolled | Questions for one assessment, without answers |
| POST | `/me/assessments/:id/attempt` | user, enrolled | Submit `answers`, get the graded result; `409` when out of attempts |
| GET | `/me/assignments` | user | Assignments for the user's courses |
| POST | `/me/assignments` | user, enrolled | `action: "submit"` with `assignmentId` and `text` or `link` |
| GET | `/me/certificates` | user | The user's certificates |
| GET | `/me/lists` | user | Cart and wishlist |
| POST | `/me/lists` | user | Add or remove a course: `list` (`cart` or `wishlist`), `courseId`, `add` |

Unpublishing a course stops new enrolments. People already enrolled can still open it, save progress, take its assessments and earn its certificate. `/courses/:id/full` returns `403` to anyone who is not enrolled, the owner or an admin. Its `assessments` list is always empty: use `/me/assessments`.

A completed enrolment stays completed when lessons are added to the course later.

## Messages and notifications

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/me/forum` | user | Discussions in published courses the user takes or teaches |
| POST | `/me/forum` | user, course member | `action: "post"` with `courseId`, `title`, `body`, or `"reply"` with `discussionId`, `body` |
| GET | `/me/messages` | user | Contacts; with `?peer=:userId`, that conversation, which is marked read |
| POST | `/me/messages` | user | Send `text` to `peer`, who must share a course as student or instructor |
| GET | `/me/announcements` | user | Latest 20 platform-wide announcements |
| GET | `/me/notifications` | user | Latest 50 notifications |
| POST | `/me/notifications/read` | user | Mark all notifications read |

## Checkout

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/checkout` | user | Order `courseIds`, or resume an unfinished payment for them. Send `mobile: true` from the app |
| POST | `/checkout/verify` | user | Check the user's own payment by `reference` and create the enrolments |
| POST | `/webhook/paystack` | public, signed | Completes the order on `charge.success`; `401` unless `x-paystack-signature` is valid. Other events are ignored |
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

## Teaching

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/me/courses` | user | Courses where the user is the instructor; empty for others |
| POST | `/me/courses` | instructor | Create a course owned by the caller; `201` |
| GET | `/me/courses/:id/full` | user, owner or admin | Course with all content and answers, for editing |
| PUT | `/me/courses/:id/content` | instructor, owner or admin | Save the complete draft: `sections`, `assessments`, `objectives`, `requirements`, `faqs`, all required. Items left out of a list are removed. Course fields such as `title`, `price` and `status` are optional |
| POST | `/courses/media?courseId=:id` | instructor, owner or admin | Upload multipart `file`: images and PDFs up to 20 MB, video up to 100 MB |
| POST | `/me/teaching/status` | instructor, owner | Set a course `id` to `status` `draft` or `pending`; returns the caller's courses |
| GET | `/me/teaching/report` | instructor | Students and monthly sales for the caller's courses |
| GET | `/me/teaching/assignments` | instructor | Assignments and submissions for the caller's courses |
| POST | `/me/teaching/assignments` | instructor, owner | `action: "create"` with `courseId`, `title`, `description`, `deadline`, `points`, or `"grade"` with `submissionId`, `grade`, `feedback` |

**Only admins publish.** When an instructor sends `status` `published` or `approved` to `POST /me/courses` or `PUT /me/courses/:id/content`, it is stored as `pending`. Once an admin has published or approved a course, its author can still save content, but the status does not change, and `POST /me/teaching/status` returns `409`. That route returns `404` for a course the caller does not own, even to an admin.

**Saving content.** `/me/courses/:id/full` and `/admin/courses/:id/full` return the course with a `revision`. Send it back with the save:

- `200` returns the saved course with the next `revision`. Use that one for the next save.
- `409` with `stale_course` means the course changed since it was loaded. Reload before saving. Repeating the same save after a lost response is accepted.
- `422` means invalid content or prices, or that an assessment with attempts was left out. Those cannot be deleted.

`revision` is optional so that older clients keep working, but without it a save overwrites other people's changes.

## Admin

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/admin/users` | admin | List users. Query: `search`, `role`, `status`, `page`, `perPage` |
| POST | `/admin/users` | admin | Create a pre-confirmed user with any role |
| PATCH | `/admin/users/:id` | admin | Update a user, including role and active state |
| DELETE | `/admin/users/:id` | admin | Delete a user and their orders; `500` if they own courses |
| GET | `/admin/instructors` | admin | Ids and names of `instructor`, `admin` and `support` accounts |
| GET | `/admin/instructors/detailed` | admin | Instructors and admins with profile and statistics. Query: `search`, `status` |
| POST | `/admin/instructors` | admin | Create an instructor, or promote the account with that email; see below |
| PATCH | `/admin/instructors/:id` | admin | Update an instructor profile or active state |
| DELETE | `/admin/instructors/:id` | admin | Demote to `student` and deactivate; nothing is deleted |
| GET | `/admin/courses` | admin | List courses. Query: `search`, `status`, `category`, `page`, `perPage` |
| POST | `/admin/courses` | admin | Create a course for an instructor |
| PATCH | `/admin/courses/:id` | admin | Update course fields, including status |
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
| GET | `/admin/orders` | admin | Every order that needs a refund, then the rest of the latest 100 |
| POST | `/admin/orders/:id/refund` | admin | Refund a completed paid order through Paystack and remove the access it gave |
| GET | `/admin/payments` | admin | Revenue summary and the 5 latest orders |
| GET | `/admin/announcements` | admin | Latest 50 announcements |
| POST | `/admin/announcements` | admin | Post an announcement and notify every user |
| DELETE | `/admin/announcements/:id` | admin | Delete an announcement |
| GET | `/admin/reports` | admin | Platform totals |
| GET | `/admin/analytics` | admin | Monthly trends |
| GET | `/admin/settings` | admin | Platform settings |
| PUT | `/admin/settings` | admin | Update platform settings |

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

### Orders, refunds and revenue

In `/admin/orders`, `duplicateCourseIds` lists paid courses the buyer already had when the order completed. `needsRefund` is `true` while such an order is completed. `/admin/payments` counts these in `needsRefundCount`.

A refund is always for the whole order. Once Paystack accepts it, the order becomes `refunded` and the enrolments it created are deleted, with their progress. If another completed order of the same buyer covers a course, that enrolment is kept and moved to the other order. Certificates and assessment attempts are kept.

| Status | Meaning |
| --- | --- |
| `200` | Refunded, or finished after an earlier attempt that Paystack had already accepted |
| `404` | No such order |
| `409` | Already refunded, not completed, or free |
| `500` | Paystack accepted the refund but access was not removed. Send the request again to finish |
| `502` | Paystack refused or could not be reached. Nothing changed here |
| `503` | The order has no payment reference, or `PAYSTACK_SECRET_KEY` is not set |

Paystack finishes refunds later, and its `refund.processed` and `refund.failed` events are not handled. Correct a refund that fails after it was accepted by hand.

Gross revenue is everything collected, including orders refunded since. Net is gross minus refunds. `/admin/payments` calls them `grossRevenue`, `netRevenue` and `refunds`; `/admin/reports` and `/admin/analytics` use `revenue.gross`, `revenue.net` and `revenue.refunds`. Monthly figures count completed orders only. Instructor payouts are a share of net: 70% in `/admin/payments`, and the `instructorShare` setting in `/admin/reports`.

### Unusable aliases

The router also matches `PATCH` and `DELETE` on `/admin/users`, `/admin/users/remove`, `/admin/courses` and `/admin/courses/remove`. The handlers take the id from the last path segment, so these always fail. Use the `/:id` routes.
