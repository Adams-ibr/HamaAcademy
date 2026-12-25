import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

/** Placeholder until the owner supplies the final Terms of Service and Privacy Policy. */
export default function LegalPage({ title }: { title: 'footer.terms' | 'footer.privacy' }) {
  const { t } = useTranslation()
  return (
    <section className="container-page max-w-2xl py-20 text-center">
      <h1 className="font-display text-3xl font-bold text-ink">{t(title)}</h1>
      <p className="mt-4 text-muted">{t('legal.pending')}</p>
      <Link to="/support" className="btn-primary mt-6">{t('mktg.contactSupport')}</Link>
    </section>
  )
}
