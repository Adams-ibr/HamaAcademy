# Owner checklist

What only you, the repository owner, can do to release the current release commit. Work from top to bottom. Each item links to the full instructions in the [release runbook](DEPLOY.md). Confirm the working tree is clean and record `git rev-parse HEAD` as the release commit.

## Release

Do 2 to 7 in one sitting, at a quiet hour.

- [ ] **1. Check and back up.** Look at the settings in Supabase, Paystack and Vercel, then back up the database. [Check first](DEPLOY.md#1-check-first), [Back up](DEPLOY.md#2-back-up)
- [ ] **2. Fix email delivery first.** This is release-critical: configure Resend (`RESEND_API_KEY` + `EMAIL_FROM`) or SMTP (`SMTP_*`, with `RESEND_API_KEY` removed), verify the actual sender domain, publish SPF, DKIM and DMARC, and test confirmation and reset emails in Gmail/Outlook. Publishing DMARC remains an owner action. [Email delivery](DEPLOY.md#email-delivery)
- [ ] **3. Update the database.** Apply the seventeen outstanding migrations in order. One of them is optional. [Apply the migrations](DEPLOY.md#3-apply-the-migrations)
- [ ] **4. Deploy the API** straight afterwards: the `auth` function in Supabase. [Deploy the function](DEPLOY.md#4-deploy-the-function)
- [ ] **5. Verify the website deployment.** Confirm Vercel's Node.js Version is 20.x or later (Settings, General; `package.json` sets `engines.node` >=20), the hosting plan fits the paid-course service, and production is on the intended commit. [Deploy the web app](DEPLOY.md#5-deploy-the-web-app)
- [ ] **6. Set the brand color and support email.** For existing databases set Admin, Settings, Branding **Primary color** to `#007A4E` explicitly; do not rely on the migration alone. Set the support email under Admin, Settings, General; while empty, the Support page shows `info@hamaacademy.com`. [Brand color and support email](DEPLOY.md#brand-color-and-support-email)
- [ ] **7. Try it out.** Register, open a course, check that visitors' addresses are recorded, and confirm the brand color. [Check the release](DEPLOY.md#6-check-the-release)

## Security before release

- [ ] **8. Change the admin password** that was once stored in the code. Anyone who has seen the repository may know it. [Admin password](DEPLOY.md#admin-password)
- [ ] **9. Reset instructors who still have the old default password.** They then choose a new one by email. [Old default password](DEPLOY.md#instructors-with-the-old-default-password)
- [ ] **10. Review every instructor account.** Until this release, anyone could register as an instructor. [Instructor accounts](DEPLOY.md#instructors-who-gave-themselves-the-role)

## Payments

- [ ] **11. Check Paystack.** Confirm both test and live webhooks point to `https://www.hamaacademy.com/api/auth/webhook/paystack`, confirm the events, make at least one refund in test mode, and search the logs. [Payment tests](DEPLOY.md#payments-in-paystack-test-mode), [Log lines](DEPLOY.md#log-lines-to-search-for), [What to confirm](DEPLOY.md#what-the-code-assumes-about-paystack)
- [ ] **12. Go through old refunds and double payments.** Some buyers may have kept access after a refund, or may still be owed money. [Access left after refunds](DEPLOY.md#orders-refunded-before-202612250002), [Unconfirmed refunds](DEPLOY.md#refunds-never-confirmed), [Double payments](DEPLOY.md#buyers-who-paid-twice)

## Android app

- [ ] **13. Create the signing key and add the four secrets on GitHub.** Keep a copy of the key somewhere safe: without it you cannot update the app. Then start the release. [Release the Android app](DEPLOY.md#8-release-the-android-app)
- [ ] **14. Confirm exam timing enforcement.** Exam start and time limits are enforced by default; confirm Supabase secrets do not set `ASSESSMENT_START_REQUIRED=false` for production. Use that flag only as a temporary escape hatch for very old clients. [Older clients](DEPLOY.md#assessments-and-older-clients)

## Content

- [ ] **15. Have the translations reviewed** by native speakers of Hausa, Igbo, Yoruba and Pidgin. [Translations](DEPLOY.md#translations)
- [ ] **16. Review and approve the Terms of Service and Privacy Policy.** Draft policies are now in `/terms` and `/privacy`; confirm the legal wording, company details and retention statements before release. The `/delete-account` route exists. [Terms and Privacy](DEPLOY.md#terms-and-privacy)

## Decide

- [ ] **17. Essay questions.** Nobody can read or grade essay answers in the product. They are stored, have no score, and an essay-only assessment does not hold back a certificate. Keep that, stop using essays, or plan a grading screen. [What happens now](../AUTH_API.md#taking-an-assessment)
