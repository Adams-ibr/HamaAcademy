import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { BrandLogo } from './BrandLogo'
import { LanguageSwitcher } from './LanguageSwitcher'
import { ThemeToggle } from './ThemeToggle'

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  const { t } = useTranslation()
  return (
    <main className="flex min-h-screen">
      <div className="hidden w-[45%] flex-col justify-between bg-brand-900 p-10 lg:flex">
        <Link to="/" className="flex w-fit items-center">
          <img src="/logo-on-dark.webp" alt="HamaAcademy" width={532} height={236} decoding="async" className="h-14 w-auto" />
        </Link>
        <div>
          <p className="max-w-md font-display text-3xl font-bold leading-snug text-white">
            {t('brand.tagline')}
          </p>
          <p className="mt-4 max-w-md text-brand-200">{t('landing.heroBody')}</p>
        </div>
      </div>
      <div className="relative flex flex-1 items-center justify-center bg-paper px-4 py-12">
        <div className="absolute right-4 top-4 flex items-center gap-1">
          <ThemeToggle compact />
          <LanguageSwitcher />
        </div>
        <div className="w-full max-w-md">
          <Link to="/" className="mb-8 inline-block lg:hidden">
            <BrandLogo className="h-14 w-auto" />
          </Link>
          <h1 className="font-display text-2xl font-bold text-ink">{title}</h1>
          <p className="mt-1.5 text-sm text-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <div className="mt-6 text-center text-sm text-muted">{footer}</div>
        </div>
      </div>
    </main>
  )
}
