import { useId, useRef, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronDown, LogOut, Menu, Search, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { Avatar } from './ui'
import { BrandLogo } from './BrandLogo'
import { LanguageSwitcher } from './LanguageSwitcher'
import { ThemeToggle } from './ThemeToggle'
import { cn } from '../lib/utils'
import { useDisclosure } from './useDisclosure'

function Logo() {
  return (
    <Link to="/" className="flex items-center">
      <BrandLogo className="h-14 w-auto" />
    </Link>
  )
}

export function Navbar() {
  const { currentUser, signOut, cart } = useApp()
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const profile = useDisclosure()
  const mobileId = useId()
  const mobileTrigger = useRef<HTMLButtonElement>(null)
  const nav = useNavigate()

  const portal = currentUser?.role === 'admin' ? '/admin' : currentUser?.role === 'instructor' ? '/instructor' : '/dashboard'

  const publicLinks = [
    ...(currentUser && cart.length ? [{ to: '/checkout', label: t('nav.cartCount', { count: cart.length }) }] : []),
    { to: '/courses', label: t('nav.courses') },
    { to: '/instructors', label: t('nav.instructors') },
    { to: '/pricing', label: t('nav.pricing') },
    { to: '/about', label: t('nav.about') },
    { to: '/blog', label: t('nav.blog') },
    { to: '/support', label: t('nav.support') }
  ]

  const portalLabel = currentUser?.role === 'admin' ? t('nav.adminDashboard') : currentUser?.role === 'instructor' ? t('nav.instructorDashboard') : t('nav.studentDashboard')

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/90 backdrop-blur" onKeyDown={(event) => {
      if (open && event.key === 'Escape') {
        setOpen(false)
        mobileTrigger.current?.focus()
      }
    }}>
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <Logo />

        <nav className="hidden items-center gap-1 lg:flex" aria-label={t('nav.home')}>
          {publicLinks.map((l) => (
            <NavLink key={l.to} to={l.to} className={({ isActive }) => cn('rounded px-3 py-2 text-sm font-medium transition-colors', isActive ? 'text-brand-700' : 'text-muted hover:text-ink')}>
              {l.label}
            </NavLink>
          ))}
          <NavLink to="/search" className="rounded p-2 text-muted hover:text-ink" aria-label={t('nav.searchCourses')}>
            <Search className="h-4.5 h-5 w-5" />
          </NavLink>
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <ThemeToggle />
          <LanguageSwitcher />
          {currentUser ? (
            <div ref={profile.container} onBlur={profile.onBlur} onKeyDown={profile.onKeyDown} className="relative">
              <button ref={profile.trigger} type="button" onClick={() => profile.setOpen(!profile.open)} aria-expanded={profile.open} aria-controls={profile.id} className="flex min-h-11 items-center gap-2 rounded-control px-2 py-1.5 hover:bg-line/50">
                <Avatar name={currentUser.name} size="sm" />
                <span className="text-sm font-medium text-ink">{currentUser.name.split(' ')[0]}</span>
                <ChevronDown className="h-4 w-4 text-muted" />
              </button>
              <div id={profile.id} hidden={!profile.open} className="card absolute right-0 z-50 mt-2 w-52 p-1.5 shadow-panel">
                <Link to={portal} onClick={() => profile.setOpen(false)} className="block rounded px-3 py-2 text-sm text-ink hover:bg-line/40">{portalLabel}</Link>
                <Link to="/profile" onClick={() => profile.setOpen(false)} className="block rounded px-3 py-2 text-sm text-ink hover:bg-line/40">{t('nav.profile')}</Link>
                <Link to="/settings" onClick={() => profile.setOpen(false)} className="block rounded px-3 py-2 text-sm text-ink hover:bg-line/40">{t('nav.settings')}</Link>
                <button type="button" onClick={() => { signOut(); profile.setOpen(false); nav('/') }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-sm text-danger hover:bg-danger/5">
                  <LogOut className="h-4 w-4" /> {t('nav.signOut')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <Link to="/login" className="btn-ghost whitespace-nowrap">{t('nav.login')}</Link>
              <Link to="/register" className="btn-primary whitespace-nowrap">{t('nav.getStarted')}</Link>
            </>
          )}
        </div>

        <button ref={mobileTrigger} type="button" className="rounded p-2.5 text-ink lg:hidden" onClick={() => setOpen(!open)} aria-label={t(open ? 'nav.closeNavigation' : 'nav.openNavigation')} aria-expanded={open} aria-controls={mobileId}>
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      <nav id={mobileId} hidden={!open} aria-label={t('nav.home')} className="max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-t border-line bg-surface lg:hidden">
        {open && (
          <div className="container-page flex flex-col gap-1 py-3">
            {publicLinks.map((l) => (
              <NavLink key={l.to} to={l.to} onClick={() => setOpen(false)} className={({ isActive }) => cn('flex min-h-11 items-center rounded px-3 text-sm font-medium', isActive ? 'bg-brand-50 text-brand-700' : 'text-ink hover:bg-line/40')}>{l.label}</NavLink>
            ))}
            <Link to="/search" onClick={() => setOpen(false)} className="flex min-h-11 items-center gap-2 rounded px-3 text-sm font-medium text-ink hover:bg-line/40"><Search className="h-4 w-4" />{t('nav.searchCourses')}</Link>
            <div className="my-2 border-t border-line" />
            {currentUser ? (
              <>
                <Link to={portal} onClick={() => setOpen(false)} className="rounded px-3 py-2.5 text-sm font-medium text-brand-700">{t('nav.dashboard')}</Link>
                <button type="button" onClick={() => { signOut(); setOpen(false); nav('/') }} className="min-h-11 rounded px-3 text-left text-sm text-danger">{t('nav.signOut')}</button>
              </>
            ) : (
              <div className="flex flex-wrap gap-2 px-3 pb-2">
                <Link to="/login" onClick={() => setOpen(false)} className="btn-outline flex-1 text-center">{t('nav.login')}</Link>
                <Link to="/register" onClick={() => setOpen(false)} className="btn-primary flex-1 text-center">{t('nav.getStarted')}</Link>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 px-3 pt-1">
              <ThemeToggle compact />
              <LanguageSwitcher inline />
            </div>
          </div>
        )}
      </nav>
    </header>
  )
}
