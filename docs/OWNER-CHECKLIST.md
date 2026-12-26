# Owner checklist

What only you, the repository owner, can do to release what is on `main`. Work from top to bottom. Each item links to the full instructions in the [release runbook](DEPLOY.md).

## Release

Do 2 to 5 in one sitting, at a quiet hour.

- [ ] **1. Check and back up.** Look at the settings in Supabase, Paystack and Vercel, then back up the database. [Check first](DEPLOY.md#1-check-first), [Back up](DEPLOY.md#2-back-up)
- [ ] **2. Update the database.** Apply the twelve outstanding migrations in order. One of them is optional. [Apply the migrations](DEPLOY.md#3-apply-the-migrations)
- [ ] **3. Deploy the API** straight afterwards: the `auth` function in Supabase. [Deploy the function](DEPLOY.md#4-deploy-the-function)
- [ ] **4. Verify the website deployment.** Confirm Vercel uses Node.js 20 or later, the hosting plan fits the paid-course service, and production is on the intended commit. [Deploy the web app](DEPLOY.md#5-deploy-the-web-app)
- [ ] **5. Try it out.** Register, open a course, and check that visitors' addresses are recorded. [Check the release](DEPLOY.md#6-check-the-release)

## Security before release

- [ ] **6. Change the admin password** that was once stored in the code. Anyone who has seen the repository may know it. [Admin password](DEPLOY.md#admin-password)
- [ ] **7. Reset instructors who still have the old default password.** They then choose a new one by email. [Old default password](DEPLOY.md#instructors-with-the-old-default-password)
- [ ] **8. Review every instructor account.** Until this release, anyone could register as an instructor. [Instructor accounts](DEPLOY.md#instructors-who-gave-themselves-the-role)

## Payments

- [ ] **9. Check Paystack.** Confirm the webhook address and events, make at least one refund in test mode, and search the logs. [Payment tests](DEPLOY.md#payments-in-paystack-test-mode), [Log lines](DEPLOY.md#log-lines-to-search-for), [What to confirm](DEPLOY.md#what-the-code-assumes-about-paystack)
- [ ] **10. Go through old refunds and double payments.** Some buyers may have kept access after a refund, or may still be owed money. [Access left after refunds](DEPLOY.md#orders-refunded-before-202612250002), [Unconfirmed refunds](DEPLOY.md#refunds-never-confirmed), [Double payments](DEPLOY.md#buyers-who-paid-twice)

## Android app

- [ ] **11. Create the signing key and add the four secrets on GitHub.** Keep a copy of the key somewhere safe: without it you cannot update the app. Then start the release. [Release the Android app](DEPLOY.md#8-release-the-android-app)
- [ ] **12. Enforce exam time limits.** Once learners use the new app, switch off the old way of submitting. Until then the limit can be avoided with an older app. [Older clients](DEPLOY.md#assessments-and-older-clients)

## Content

- [ ] **13. Have the translations reviewed** by native speakers of Hausa, Igbo, Yoruba and Pidgin. [Translations](DEPLOY.md#translations)
- [ ] **14. Supply the Terms of Service and Privacy Policy.** The pages are placeholders now. [Terms and Privacy](DEPLOY.md#terms-and-privacy)
- [ ] **15. Set the support email** under Admin, Settings. [Support email](DEPLOY.md#support-email)

## Decide

- [ ] **16. Essay questions.** Nobody can read or grade essay answers in the product. They are stored, have no score, and an essay-only assessment does not hold back a certificate. Keep that, stop using essays, or plan a grading screen. [What happens now](../AUTH_API.md#taking-an-assessment)
