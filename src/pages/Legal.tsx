import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'

const UPDATED = '1 January 2027'
const CONTACT = 'info@hamaacademy.com'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="font-display text-xl font-semibold text-ink">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted">{children}</div>
    </section>
  )
}

function Terms() {
  return (
    <>
      <p className="mt-4 text-sm text-muted">Last updated: {UPDATED}</p>
      <p className="mt-4 text-muted">
        These Terms of Service (“Terms”) govern your access to and use of Hama Academy, including our website,
        mobile apps, courses, assessments, certificates and related services (the “Services”). By creating an
        account or using the Services, you agree to these Terms. If you do not agree, do not use the Services.
      </p>

      <Section title="1. Accounts">
        <p>
          You must provide accurate registration information and keep your login details secure. You are responsible
          for activity under your account. Tell us promptly at {CONTACT} if you believe your account has been
          compromised. You must be old enough to form a binding contract in your jurisdiction; if you are under 18,
          use the Services with the involvement of a parent or guardian.
        </p>
      </Section>

      <Section title="2. Courses and access">
        <p>
          Enrolment gives you a personal, non-transferable, non-exclusive licence to access the course content you
          have enrolled in, for your own learning. You may not share, resell, record, scrape, redistribute or
          commercially exploit course content or another person’s account. Course content, assessments and
          certificates may be updated, corrected or retired over time. We do not guarantee that a course will
          always be available or that a certificate will be accepted by any particular employer or institution.
        </p>
      </Section>

      <Section title="3. Payments, refunds and taxes">
        <p>
          Paid courses are processed by Paystack. Prices are shown in Nigerian Naira unless stated otherwise, and
          may change before you complete a purchase. You authorise us and Paystack to charge the amount shown at
          checkout. We do not store full card details on our servers. Refund requests may be considered within
          the refund window shown in your account or checkout, and where required by law, including for duplicate
          payments or technical failures. Approved refunds are processed through Paystack and access to the
          refunded course is removed when the refund is accepted. Abuse of payments, chargebacks or refunds is not
          permitted.
        </p>
      </Section>

      <Section title="4. Assessments, assignments and certificates">
        <p>
          Assessments and assignments must reflect your own work unless collaboration is expressly allowed. We may
          review, invalidate or regrade attempts affected by technical faults, suspected cheating or abuse. A
          certificate is issued when the course requirements are met and can be verified through our certificate
          verification page. Certificates are a record of completion on Hama Academy, not a guarantee of any
          professional licence or qualification.
        </p>
      </Section>

      <Section title="5. Acceptable use">
        <p>
          You must not misuse the Services, including by attempting to access another account, interfering with
          security or availability, uploading malware or unlawful content, harassing other users, infringing
          intellectual property, or using automated tools to scrape or overload the Services. We may suspend or
          close accounts that violate these Terms or pose a risk to users or the platform.
        </p>
      </Section>

      <Section title="6. Instructors and user content">
        <p>
          If you teach on Hama Academy, you retain ownership of your original course content and grant Hama Academy
          a licence to host, display, deliver and promote it on the Services. You confirm that you have the rights
          to publish the content you upload. You are responsible for your posts, messages, files and other content.
          Do not upload confidential information or material you do not have permission to use.
        </p>
      </Section>

      <Section title="7. Availability and disclaimers">
        <p>
          The Services are provided on an “as available” basis. We work to keep them secure and available, but we
          do not guarantee uninterrupted or error-free operation. To the extent permitted by law, we disclaim
          implied warranties of merchantability, fitness for a particular purpose and non-infringement. Nothing in
          these Terms limits rights that cannot be limited by law.
        </p>
      </Section>

      <Section title="8. Limitation of liability">
        <p>
          To the extent permitted by law, Hama Academy and its team are not liable for indirect, incidental,
          special, consequential or punitive losses, or for loss of data, profits, opportunities or goodwill
          arising from your use of the Services. Our total liability for a claim relating to a paid course is
          limited to the amount you paid for that course, except where the law requires otherwise.
        </p>
      </Section>

      <Section title="9. Termination and changes">
        <p>
          You may stop using the Services at any time and can request deletion of your account from your account
          settings or our <Link to="/delete-account" className="font-medium text-brand-700 hover:underline">account deletion page</Link>.
          We may suspend or end access for breach of these Terms or where required by law. We may update these
          Terms as the Services evolve; we will publish the updated version on this page and update the date
          above. Continued use after an update means you accept the revised Terms.
        </p>
      </Section>

      <Section title="10. Governing law and contact">
        <p>
          These Terms are governed by the laws of the Federal Republic of Nigeria, without regard to conflict of
          law rules. Questions about these Terms can be sent to{' '}
          <a href={`mailto:${CONTACT}`} className="font-medium text-brand-700 hover:underline">{CONTACT}</a> or
          through our <Link to="/support" className="font-medium text-brand-700 hover:underline">support page</Link>.
        </p>
      </Section>
    </>
  )
}

function Privacy() {
  return (
    <>
      <p className="mt-4 text-sm text-muted">Last updated: {UPDATED}</p>
      <p className="mt-4 text-muted">
        Hama Academy Ltd (“Hama Academy”, “we”, “us”) respects your privacy. This Privacy Policy explains what
        personal data we collect when you use our website, mobile apps, courses and related Services, why we use
        it, who we share it with and the choices you have. It applies to learners, instructors, administrators and
        visitors.
      </p>

      <Section title="1. Data we collect">
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Account data:</strong> name, email address, password hash (we do not store plaintext passwords), role, profile details, optional avatar, title, bio and skills.</li>
          <li><strong>Learning data:</strong> enrolments, lesson progress, completed lessons, assessment answers and attempts, assignments, certificates, reviews, notes, messages and community posts.</li>
          <li><strong>Payment data:</strong> order details, amount, payment status, payment reference and refund or dispute records. Card details are entered with Paystack and are not stored on our servers.</li>
          <li><strong>Communications and preferences:</strong> notification preferences, email-confirmation and password-reset token records, and support messages you send us.</li>
          <li><strong>Technical and security data:</strong> session token records, IP address, browser or device information, and basic logs used to secure and operate the Services.</li>
          <li><strong>Local device data:</strong> login token, theme, language, cart, wishlist, notes and drafts stored in your browser or app storage.</li>
        </ul>
      </Section>

      <Section title="2. How we use data">
        <p>
          We use personal data to create and secure accounts, deliver courses and assessments, issue and verify
          certificates, process payments and refunds, send transactional emails such as confirmation and password
          reset links, provide support, prevent fraud and abuse, maintain platform security, understand how the
          Services are used, and meet legal and accounting obligations. We rely on your consent, performance of
          our contract with you, our legitimate interests in operating and securing the Services, and legal
          obligations as applicable.
        </p>
      </Section>

      <Section title="3. Sharing and processors">
        <p>
          We share data with service providers who help us operate the Services, including Supabase (database,
          functions and file storage), Paystack (payments, refunds and disputes), our email delivery provider
          (Resend or our configured SMTP provider), Vercel (website hosting) and Google Fonts (font delivery).
          Instructors can see the learning activity needed to teach and support their courses. We do not sell
          personal data, and we only disclose data to authorities or other parties where required by law or
          necessary to protect rights and safety.
        </p>
      </Section>

      <Section title="4. Retention and account deletion">
        <p>
          After three months of inactivity, student accounts are eligible for deletion following
          at least 14 days’ notice. We exclude accounts with enrolments, certificates or orders
          pending review. We remove failed orders without a payment reference after three months
          if there is no refund, dispute or linked enrolment. You can delete your account from your account settings or our{' '}
          <Link to="/delete-account" className="font-medium text-brand-700 hover:underline">account deletion page</Link>.
          When you delete your account, we remove your profile details, enrolments, certificates, progress,
          messages and other private content. Where you have orders, we retain an anonymised account record and
          the associated order, payment, refund and dispute records for accounting, fraud prevention and legal
          compliance. We clear local session data when you sign out or delete your account, and you can clear
          browser or app storage yourself.
        </p>
      </Section>

      <Section title="5. Security">
        <p>
          We use technical and organisational measures including hashed passwords, hashed session tokens,
          encrypted connections (HTTPS/TLS), role-based access controls and database security policies. No method
          of transmission or storage is completely secure, so we cannot guarantee absolute security. Contact us
          promptly if you suspect unauthorised access to your account.
        </p>
      </Section>

      <Section title="6. Your rights">
        <p>
          Depending on your location, you may have rights to access, correct, delete, restrict or object to the
          processing of your personal data, to request a portable copy, or to withdraw consent. You can update
          most account details in your profile settings. To make a request or ask a question, contact us at{' '}
          <a href={`mailto:${CONTACT}`} className="font-medium text-brand-700 hover:underline">{CONTACT}</a>.
          We may need to verify your identity before acting on a request. You may also complain to your local data
          protection authority.
        </p>
      </Section>

      <Section title="7. Cookies and local storage">
        <p>
          We use browser and app storage for essential features such as keeping you signed in, remembering your
          language and theme, holding your cart and saving local notes or drafts. We do not use third-party
          advertising trackers. You can clear local storage in your browser or app settings, but some features
          may stop working until you sign in again.
        </p>
      </Section>

      <Section title="8. Children">
        <p>
          Learners under 18 need a parent or legal guardian to contact {CONTACT} before registration.
          During a live video call, staff check identity and parental authority, explain the use of
          learning data and request permission. Please do not email identity documents or child details.
          We record the guardian email, staff identifier, notice version and approval time. We do not
          retain a video or an identity document. A single-use code expires after 48 hours.
          Use a nickname and the verified guardian email. We use progress and assessment records to
          deliver lessons. A guardian may contact {CONTACT} to review or delete records or withdraw
          permission. Withdrawal disables access and ends existing sessions.
        </p>
      </Section>

      <Section title="9. Changes to this policy">
        <p>
          We may update this Privacy Policy when our Services or legal requirements change. We will publish the
          updated policy on this page and update the date above. Where a change is significant, we will provide
          additional notice where appropriate.
        </p>
      </Section>

      <Section title="10. Contact">
        <p>
          Hama Academy Ltd is responsible for the personal data described in this policy. Contact us at{' '}
          <a href={`mailto:${CONTACT}`} className="font-medium text-brand-700 hover:underline">{CONTACT}</a> or
          through our <Link to="/support" className="font-medium text-brand-700 hover:underline">support page</Link>.
        </p>
      </Section>
    </>
  )
}

export default function LegalPage({ title }: { title: 'footer.terms' | 'footer.privacy' }) {
  const { t } = useTranslation()
  return (
    <main className="container-page max-w-3xl py-14 lg:py-20">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700">Hama Academy</p>
      <h1 className="mt-2 font-display text-3xl font-bold text-ink lg:text-4xl">{t(title)}</h1>
      {title === 'footer.terms' ? <Terms /> : <Privacy />}
    </main>
  )
}
