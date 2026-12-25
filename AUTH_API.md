# Hama Academy API reference

The whole API is one Supabase Edge Function, [`supabase/functions/auth/`](supabase/functions/auth/README.md). Despite the name it serves courses, enrolments, payments and admin as well as auth. If this file and [`router.ts`](supabase/functions/auth/router.ts) disagree, the router is right; update this file.

## Conventions

- **Base URL:** `https://www.hamaacademy.com/api/auth`. Vercel rewrites it to the function, and every path below is relative to it.
- **Bodies:** JSON in and out, except `POST /courses/media` (multipart).
- **Errors:** an HTTP status with `{ "error": "message" }`. Common ones are `401` not signed in, `403` wrong role or owner, `404`, `409` conflict, `422` invalid input.
- **Auth:** `Authorization: Bearer <token>`. The token comes from `POST /login`. It is opaque, not a JWT, and expires after 30 days. Changing or resetting the password, or disabling the account, revokes every session.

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
| POST | `/register` | public | Create a `student` or `instructor` account and email a confirmation link |
| POST | `/resend-confirmation` | public | Resend that link; needs `email` and `password`, once a minute |
| POST | `/verify-email` | public | Confirm the address with the emailed `token` |
| POST | `/login` | public | Exchange `email` and `password` for `{ user, token }` |
| POST | `/logout` | public | Revoke the token sent, if any; always `204` |
| POST | `/forgot-password` | public | Email a reset link; same response whether or not the account exists |
| POST | `/reset-password` | public | Set a new `password` with the emailed `token` |
| GET | `/me` | user | Current user |
| PATCH | `/profile` | user | Update the user's own profile fields |
| POST | `/change-password` | user | Needs `currentPassword` and `newPassword`; signs out every session |
| POST | `/me/email` | user | Change email; needs `newEmail` and `password` |
| POST | `/me/avatar` | user | Upload a base64 image `dataUrl`, 2 MB maximum |
| GET | `/me/preferences` | user | Notification, privacy and language preferences |
| PUT | `/me/preferences` | user | Update those preferences |
| GET | `/me/sessions` | user | The user's latest 50 sessions |
| POST | `/me/sessions/revoke` | user | Sign out every session except the current one |
| DELETE | `/account` | user | Permanently delete the account; `204` |

`POST /register` takes `{ name, email, password, role? }` and returns `201` with `{ "user": { ... }, "pendingConfirmation": true }` and **no token**. Login returns `403` until the emailed link is opened. If registration returns `503`, the account exists but the email failed: use `/resend-confirmation`. Passwords need at least 8 characters.

Emailed links are valid for 24 hours, although the email text says 30 minutes.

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
| GET | `/courses/:id/full` | user, enrolled | A published course with lesson content; uploaded media links last one hour |
| GET | `/me/enrollments` | user | The user's enrolments, with course summaries |
| POST | `/me/enrollments` | user | Enrol in a free course by `courseId`; paid courses return `409` |
| PATCH | `/me/enrollments/:courseId` | user, enrolled | Save `completedLessons` and `currentLessonId` |
| GET | `/me/assessments` | user | Assessments for enrolled courses, with best score |
| GET | `/me/assessments/:id` | user, enrolled | Questions for one assessment, without answers |
| POST | `/me/assessments/:id/attempt` | user, enrolled | Submit `answers`, get the graded result; `409` when out of attempts |
| GET | `/me/assignments` | user | Assignments for the user's courses |
| POST | `/me/assignments` | user, enrolled | `action: "submit"` with `assignmentId` and `text` or `link` |
| GET | `/me/certificates` | user | The user's certificates |
| GET | `/me/lists` | user | Cart and wishlist |
| POST | `/me/lists` | user | Add or remove a course: `list` (`cart` or `wishlist`), `courseId`, `add` |

## Messages and notifications

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/me/forum` | user | Discussions in courses the user takes or teaches |
| POST | `/me/forum` | user, course member | `action: "post"` with `courseId`, `title`, `body`, or `"reply"` with `discussionId`, `body` |
| GET | `/me/messages` | user | Contacts; with `?peer=:userId`, that conversation, which is marked read |
| POST | `/me/messages` | user | Send `text` to `peer`, who must share a course as student or instructor |
| GET | `/me/announcements` | user | Latest 20 platform-wide announcements |
| GET | `/me/notifications` | user | Latest 50 notifications |
| POST | `/me/notifications/read` | user | Mark all notifications read |

## Checkout

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/checkout` | user | Order `courseIds`. Free orders complete at once; paid ones return `201` with a Paystack `authorizationUrl` and `reference`. Send `mobile: true` from the app |
| POST | `/checkout/verify` | user | Confirm the user's own payment by `reference` and create the enrolments |
| POST | `/webhook/paystack` | public, signed | Completes the order on `charge.success`; `401` unless `x-paystack-signature` is valid |
| GET | `/me/orders` | user | The user's orders |

Without `PAYSTACK_SECRET_KEY`, paid checkout returns `409`.

## Teaching

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/me/courses` | user | Courses where the user is the instructor; empty for others |
| POST | `/me/courses` | instructor | Create a course owned by the caller |
| GET | `/me/courses/:id/full` | user, owner or admin | Course with all content and answers, for editing |
| PUT | `/me/courses/:id/content` | instructor, owner or admin | Save the complete draft: `sections`, `assessments`, `objectives`, `requirements`, `faqs`. Anything left out is removed |
| POST | `/courses/media?courseId=:id` | instructor, owner or admin | Upload multipart `file`: images and PDFs up to 20 MB, video up to 100 MB |
| POST | `/me/teaching/status` | instructor, owner | Set a course `id` to `status` `draft` or `pending` |
| GET | `/me/teaching/report` | instructor | Students and monthly sales for the caller's courses |
| GET | `/me/teaching/assignments` | instructor | Assignments and submissions for the caller's courses |
| POST | `/me/teaching/assignments` | instructor, owner | `action: "create"` with `courseId`, `title`, `description`, `deadline`, `points`, or `"grade"` with `submissionId`, `grade`, `feedback` |

## Admin

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/admin/users` | admin | List users. Query: `search`, `role`, `status`, `page`, `perPage` |
| POST | `/admin/users` | admin | Create a pre-confirmed user with any role |
| PATCH | `/admin/users/:id` | admin | Update a user, including role and active state |
| DELETE | `/admin/users/:id` | admin | Delete a user |
| GET | `/admin/instructors` | admin | Ids and names of accounts that can own a course |
| GET | `/admin/instructors/detailed` | admin | Instructors with profile and statistics. Query: `search`, `status` |
| POST | `/admin/instructors` | admin | Create an instructor, or promote the account with that email. Send a unique `password` |
| PATCH | `/admin/instructors/:id` | admin | Update an instructor profile or active state |
| DELETE | `/admin/instructors/:id` | admin | Demote to `student` and deactivate; nothing is deleted |
| GET | `/admin/courses` | admin | List courses. Query: `search`, `status`, `category`, `page`, `perPage` |
| POST | `/admin/courses` | admin | Create a course for an instructor |
| PATCH | `/admin/courses/:id` | admin | Update course fields, including status |
| DELETE | `/admin/courses/:id` | admin | Delete a course; `409` if it has orders |
| GET | `/admin/courses/:id/full` | admin | Any course with all content |
| PUT | `/admin/courses/:id/content` | admin | Same as `/me/courses/:id/content`, for any course |
| GET | `/admin/categories` | admin | List categories |
| POST | `/admin/categories` | admin | Create a category |
| PATCH | `/admin/categories/:id` | admin | Update a category |
| DELETE | `/admin/categories/:id` | admin | Delete a category; `409` if it has courses |
| GET | `/admin/enrollments` | admin | Latest 100 enrolments |
| GET | `/admin/certificates` | admin | Latest 100 certificates |
| GET | `/admin/assessment-attempts` | admin | Latest 500 assessment attempts |
| GET | `/admin/orders` | admin | Latest 100 orders |
| POST | `/admin/orders/:id/refund` | admin | Refund a completed paid order through Paystack |
| GET | `/admin/payments` | admin | Revenue summary and recent orders |
| GET | `/admin/announcements` | admin | Latest 50 announcements |
| POST | `/admin/announcements` | admin | Post an announcement and notify every user |
| DELETE | `/admin/announcements/:id` | admin | Delete an announcement |
| GET | `/admin/reports` | admin | Platform totals |
| GET | `/admin/analytics` | admin | Monthly trends |
| GET | `/admin/settings` | admin | Platform settings |
| PUT | `/admin/settings` | admin | Update platform settings |

### Unusable aliases

The router also matches `PATCH` and `DELETE` on `/admin/users`, `/admin/users/remove`, `/admin/courses` and `/admin/courses/remove`. The handlers take the id from the last path segment, so these always fail. Use the `/:id` routes.
