import { useEffect, useId, useRef, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronRight, LogOut, Menu, Search, X } from 'lucide-react'
import { useApp } from '../lib/store'
import { Avatar } from './ui'
import { BrandLogo } from './BrandLogo'
import { LanguageSwitcher } from './LanguageSwitcher'
import { ThemeToggle } from './ThemeToggle'
import { cn } from '../lib/utils'
import { useDisclosure } from './useDisclosure'

function Logo() {
  return (
    <Link to="/" className="flex items-center transition-transform duration-300 hover:scale-[1.03]">
      <BrandLogo className="h-12 w-auto sm:h-14" />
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

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [open])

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
    <header className="sticky top-0 z-40 border-b border-line bg-paper/85 shadow-[0_10px_30px_-26px_rgb(var(--brand-500)/0.55)] backdrop-blur-xl" onKeyDown={(event) => {
      if (open && event.key === 'Escape') {
        setOpen(false)
        mobileTrigger.current?.focus()
      }
    }}>
      <div className="container-page flex h-16 items-center justify-between gap-4">
        <Logo />

        <nav className="hidden items-center gap-0.5 lg:flex" aria-label={t('nav.home')}>
          {publicLinks.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              className={({ isActive }) => cn(
                'group relative rounded-full px-3.5 py-2 text-sm font-medium transition-all duration-200',
                isActive
                  ? 'bg-brand-50 text-brand-700 shadow-[0_0_0_1px_rgb(var(--brand-500)/0.12)]'
                  : 'text-muted hover:-translate-y-0.5 hover:bg-brand-50/60 hover:text-ink'
              )}
            >
              {({ isActive }) => (
                <>
                  <span className="relative z-10">{l.label}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute inset-x-3 bottom-1 h-0.5 origin-center rounded-full bg-brand-500 transition-transform duration-300',
                      isActive ? 'scale-x-100' : 'scale-x-0 group-hover:scale-x-100 group-hover:opacity-50'
                    )}
                  />
                </>
              )}
            </NavLink>
          ))}
          <NavLink to="/search" className="group rounded-full p-2 text-muted transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-50/60 hover:text-brand-700" aria-label={t('nav.searchCourses')}>
            <Search className="h-5 w-5 transition-transform duration-300 group-hover:rotate-[-8deg] group-hover:scale-110" />
          </NavLink>
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <ThemeToggle />
          <LanguageSwitcher />
          {currentUser ? (
            <div ref={profile.container} onBlur={profile.onBlur} onKeyDown={profile.onKeyDown} className="relative">
              <button ref={profile.trigger} type="button" onClick={() => profile.setOpen(!profile.open)} aria-expanded={profile.open} aria-controls={profile.id} className="flex min-h-11 items-center gap-2 rounded-full px-2 py-1.5 transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-50/70">
                <Avatar name={currentUser.name} size="sm" className="ring-2 ring-transparent transition-all duration-200 hover:ring-brand-300" />
                <span className="text-sm font-medium text-ink">{currentUser.name.split(' ')[0]}</span>
                <ChevronDown className={cn('h-4 w-4 text-muted transition-transform duration-200', profile.open && 'rotate-180')} />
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

        <button ref={mobileTrigger} type="button" className="group rounded-full p-2.5 text-ink transition-colors hover:bg-brand-50/70 lg:hidden" onClick={() => setOpen(!open)} aria-label={t(open ? 'nav.closeNavigation' : 'nav.openNavigation')} aria-expanded={open} aria-controls={mobileId}>
          {open ? <X className="h-6 w-6 transition-transform duration-200 group-hover:rotate-90" /> : <Menu className="h-6 w-6 transition-transform duration-200 group-hover:rotate-6" />}
        </button>
      </div>

      <nav id={mobileId} hidden={!open} aria-label={t('nav.home')} className="absolute inset-x-0 top-full z-50 h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-t border-line bg-paper lg:hidden">
        {open && (
          <div className="container-page flex min-h-[calc(100dvh-4rem)] flex-col py-4">
            <div className="flex flex-col gap-1">
              {publicLinks.map((l) => (
                <NavLink key={l.to} to={l.to} onClick={() => setOpen(false)} className={({ isActive }) => cn('group flex min-h-12 items-center justify-between rounded-2xl px-3.5 text-base font-semibold transition-all duration-200', isActive ? 'bg-brand-50 text-brand-700 shadow-[0_0_0_1px_rgb(var(--brand-500)/0.1)]' : 'text-ink hover:bg-brand-50/50')}>
                  {({ isActive }) => (
                    <>
                      <span>{l.label}</span>
                      <ChevronRight className={cn('h-4 w-4 transition-transform duration-200', isActive ? 'text-brand-500' : 'text-muted group-hover:translate-x-0.5')} />
                    </>
                  )}
                </NavLink>
              ))}
              <Link to="/search" onClick={() => setOpen(false)} className="group flex min-h-12 items-center justify-between rounded-2xl px-3.5 text-base font-semibold text-ink transition-all duration-200 hover:bg-brand-50/50">
                <span className="flex items-center gap-2.5"><Search className="h-4 w-4" />{t('nav.searchCourses')}</span>
                <ChevronRight className="h-4 w-4 text-muted transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </div>
            <div className="my-4 border-t border-line" />
            {currentUser ? (
              <div className="flex flex-col gap-2">
                <Link to={portal} onClick={() => setOpen(false)} className="flex min-h-12 items-center justify-between rounded-2xl bg-brand-50 px-3.5 text-base font-semibold text-brand-700">
                  {t('nav.dashboard')} <ChevronRight className="h-4 w-4" />
                </Link>
                <button type="button" onClick={() => { signOut(); setOpen(false); nav('/') }} className="flex min-h-12 items-center gap-2 rounded-2xl px-3.5 text-left text-base font-semibold text-danger transition-colors hover:bg-danger/5">
                  <LogOut className="h-4 w-4" /> {t('nav.signOut')}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <Link to="/register" onClick={() => setOpen(false)} className="btn-primary w-full text-center">{t('nav.getStarted')}</Link>
                <Link to="/login" onClick={() => setOpen(false)} className="btn-outline w-full text-center">{t('nav.login')}</Link>
              </div>
            )}
            <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-4">
              <ThemeToggle />
              <LanguageSwitcher inline />
            </div>
          </div>
        )}
      </nav>
    </header>
  )
}
