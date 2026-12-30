import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Facebook, Instagram, Linkedin, Twitter, Youtube } from 'lucide-react'
import { isWebLink } from '../lib/utils'
import { BrandLogo } from './BrandLogo'

// Platform settings have no social addresses. Fill one in here and its icon appears.
const SOCIAL = [
  { name: 'Twitter', url: '', Icon: Twitter },
  { name: 'LinkedIn', url: '', Icon: Linkedin },
  { name: 'YouTube', url: '', Icon: Youtube },
  { name: 'Instagram', url: '', Icon: Instagram },
  { name: 'Facebook', url: '', Icon: Facebook }
].filter((link) => isWebLink(link.url))

export function Footer() {
  const { t } = useTranslation()

  const cols = [
    { title: t('footer.platform'), links: [{ label: t('nav.courses'), to: '/courses' }, { label: t('nav.categories'), to: '/courses' }, { label: t('footer.learningPaths'), to: '/courses' }, { label: t('nav.instructors'), to: '/instructors' }, { label: t('nav.pricing'), to: '/pricing' }] },
    { title: t('footer.resources'), links: [{ label: t('nav.blog'), to: '/blog' }, { label: t('footer.helpCenter'), to: '/support' }, { label: t('footer.verifyCertificate'), to: '/verify-certificate' }, { label: t('nav.community'), to: '/community' }, { label: t('nav.about'), to: '/about' }] },
    { title: t('footer.company'), links: [{ label: t('footer.aboutUs'), to: '/about' }, { label: t('footer.careers'), to: '/about' }, { label: t('footer.forBusiness'), to: '/pricing' }, { label: t('footer.becomeInstructor'), to: '/support' }] },
    { title: t('footer.support'), links: [{ label: t('footer.contact'), to: '/support' }, { label: t('footer.faqs'), to: '/support' }, { label: t('footer.terms'), to: '/terms' }, { label: t('footer.privacy'), to: '/privacy' }, { label: t('settings.deleteAccount'), to: '/delete-account' }] }
  ]

  return (
    <footer className="border-t border-line bg-surface">
      <div className="container-page py-14">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_2fr]">
          <div>
            <div className="flex items-center">
              <BrandLogo className="h-14 w-auto" />
            </div>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
              {t('footer.tagline')}
            </p>
            {SOCIAL.length > 0 && <div className="mt-5 flex gap-2">
              {SOCIAL.map(({ name, url, Icon }) => (
                <a key={name} href={url} target="_blank" rel="noopener noreferrer" aria-label={name} className="rounded-card border border-line p-2.5 text-muted transition-colors hover:border-brand-300 hover:text-brand-700">
                  <Icon className="h-4 w-4" />
                </a>
              ))}
            </div>}
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            {cols.map((col) => (
              <div key={col.title}>
                <h2 className="text-sm font-semibold text-ink">{col.title}</h2>
                <ul className="mt-3 space-y-2">
                  {col.links.map((l) => (
                    <li key={l.label}>
                      <Link to={l.to} className="text-sm text-muted transition-colors hover:text-brand-700">{l.label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 border-t border-line pt-8">
          <p className="text-sm text-muted">© {new Date().getFullYear()} {t('brand.name')}. {t('footer.rights')}</p>
        </div>
      </div>
    </footer>
  )
}
