import { useEffect, useId, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import { Bell, BookOpen, ChevronDown, LogOut, MessageSquare, Settings, ShoppingBag, Users, X, Home, Search, PanelLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../lib/store'
import { Avatar, LoadError, useModalDialog } from '../components/ui'
import { BrandLogo } from '../components/BrandLogo'
import { ThemeToggle } from '../components/ThemeToggle'
import { useDisclosure } from '../components/useDisclosure'
import { cn } from '../lib/utils'

export interface NavItem { label: string; to: string; icon: React.ReactNode; end?: boolean }

function SidebarContent({ nav, role, onNavigate }: { nav: NavItem[]; role: string; onNavigate?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-5">
      <Link to="/" onClick={onNavigate} className="flex items-center px-2">
        <BrandLogo className="h-12 w-auto" />
      </Link>
      <div>
        <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">{t(`nav.${role}Dashboard`)}</p>
        <nav className="flex flex-col gap-0.5" aria-label={t(`nav.${role}Dashboard`)}>
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) => cn(
                'flex items-center gap-3 rounded-control px-2.5 py-2 text-sm font-medium transition-colors',
                isActive ? 'bg-brand-50 text-brand-700' : 'text-muted hover:bg-line/40 hover:text-ink'
              )}
            >
              {item.icon}{t(item.label)}
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="mt-auto border-t border-line pt-3">
        <NavLink to="/settings" onClick={onNavigate} className={({ isActive }) => cn('flex items-center gap-3 rounded-control px-2.5 py-2 text-sm font-medium', isActive ? 'bg-brand-50 text-brand-700' : 'text-muted hover:bg-line/40 hover:text-ink')}>
          <Settings className="h-4 w-4" />{t('nav.settings')}
        </NavLink>
        <Link to="/" onClick={onNavigate} className="flex items-center gap-3 rounded-control px-2.5 py-2 text-sm font-medium text-muted hover:bg-line/40 hover:text-ink">
          <Home className="h-4 w-4" />{t('nav.backToSite')}
        </Link>
      </div>
    </div>
  )
}

const MOBILE_NAV: NavItem[] = [
  { label: 'nav.home', to: '/', icon: <Home className="h-5 w-5" />, end: true },
  { label: 'nav.learn', to: '/dashboard', icon: <BookOpen className="h-5 w-5" />, end: true },
  { label: 'nav.courses', to: '/discover', icon: <Search className="h-5 w-5" /> },
  { label: 'nav.messages', to: '/messages', icon: <MessageSquare className="h-5 w-5" /> },
  { label: 'nav.profile', to: '/profile', icon: <Users className="h-5 w-5" /> }
]

export function PortalLayout({ nav, role }: { nav: NavItem[]; role: string }) {
  const { currentUser, signOut, notifications, studentData, reloadStudentData, unreadMsg, cart } = useApp()
  const { t } = useTranslation()
  const [mobileNav, setMobileNav] = useState(false)
  const drawer = useModalDialog(mobileNav)
  const drawerId = useId()
  const notificationsMenu = useDisclosure()
  const profile = useDisclosure()
  const navTo = useNavigate()
  useEffect(() => {
    if (!mobileNav) return
    const desktop = window.matchMedia('(min-width: 1024px)')
    const closeOnDesktop = () => { if (desktop.matches) setMobileNav(false) }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [mobileNav])
  if (!currentUser) return null

  const unread = (notifications ?? []).filter((n) => !n.read).length
  return (
    <div className="min-h-screen bg-paper">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 overflow-y-auto overscroll-contain border-r border-line bg-surface px-3 py-5 lg:block">
        <SidebarContent nav={nav} role={role} />
      </aside>

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-1 border-b border-line bg-surface/90 px-4 backdrop-blur sm:px-6">
          <button type="button" className="rounded p-3 text-ink lg:hidden" onClick={() => setMobileNav(true)} aria-label={t('nav.openNavigation')} aria-haspopup="dialog" aria-controls={drawerId}>
            <PanelLeft className="h-5 w-5" />
          </button>
          <div className="hidden text-sm text-muted lg:block">
            <Link to="/" className="hover:text-brand-700">HamaAcademy</Link>
            <span className="mx-2 text-line">/</span>
            <span className="font-medium text-ink">{t(`nav.${role}Dashboard`)}</span>
          </div>
          <div className="flex items-center gap-1">
            <Link to="/messages" aria-label={t('nav.unreadMessages', { count: unreadMsg })} className="hidden items-center gap-1 p-2 text-muted min-[360px]:flex">
              <MessageSquare className="h-5 w-5" />{!!unreadMsg && <span className="text-xs font-bold text-brand-700">{unreadMsg}</span>}
            </Link>
            <Link to="/checkout" aria-label={t('nav.cartCount', { count: cart.length })} className="flex items-center gap-1 p-2 text-muted">
              <ShoppingBag className="h-5 w-5" />{cart.length}
            </Link>
            <Link to="/search" className="hidden rounded p-2 text-muted hover:bg-line/40 hover:text-ink min-[360px]:inline-flex" aria-label={t('common.search')}>
              <Search className="h-4.5 h-5 w-5" />
            </Link>
            <ThemeToggle compact className="hidden h-9 px-2.5 min-[360px]:inline-flex" />

            <div ref={notificationsMenu.container} onBlur={notificationsMenu.onBlur} onKeyDown={notificationsMenu.onKeyDown}>
              <button ref={notificationsMenu.trigger} type="button" onClick={() => notificationsMenu.setOpen(!notificationsMenu.open)} className="relative rounded p-2 text-muted hover:bg-line/40 hover:text-ink" aria-label={t('nav.notifications')} aria-expanded={notificationsMenu.open} aria-controls={notificationsMenu.id}>
                <Bell className="h-5 w-5" />
                {unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">{unread}</span>}
              </button>
              <div id={notificationsMenu.id} hidden={!notificationsMenu.open} className="card absolute right-4 top-full z-50 mt-2 w-80 max-w-[calc(100%-2rem)] shadow-panel">
                <div className="flex items-center justify-between border-b border-line px-4 py-3">
                  <p className="text-sm font-semibold text-ink">{t('nav.notifications')}</p>
                  <Link to="/notifications" onClick={() => notificationsMenu.setOpen(false)} className="text-xs font-medium text-brand-700 hover:underline">{t('common.seeAll')}</Link>
                </div>
                <div className="max-h-80 overflow-y-auto">
                  {studentData.notifications === 'ready' && !notifications.length && <p className="px-4 py-3 text-sm text-muted">{t('notif.emptyBody')}</p>}
                  {studentData.notifications === 'error' && <LoadError className="border-0 p-6" onRetry={reloadStudentData} />}
                  {notifications.slice(0, 5).map((n) => (
                    <Link key={n.id} to={n.link ?? '/notifications'} onClick={() => notificationsMenu.setOpen(false)} className="flex gap-3 border-b border-line px-4 py-3 last:border-0 hover:bg-line/30">
                      <div className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read ? 'bg-line' : 'bg-brand-500')} />
                      <div>
                        <p className="text-sm font-medium text-ink">{n.title}</p>
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted">{n.message}</p>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            <div ref={profile.container} onBlur={profile.onBlur} onKeyDown={profile.onKeyDown} className="relative">
              <button ref={profile.trigger} type="button" onClick={() => profile.setOpen(!profile.open)} className="flex items-center gap-2 rounded p-1.5 hover:bg-line/40" aria-label={t('nav.profile')} aria-expanded={profile.open} aria-controls={profile.id}>
                <Avatar name={currentUser.name} size="sm" />
                <ChevronDown className="hidden h-4 w-4 text-muted sm:block" />
              </button>
              <div id={profile.id} hidden={!profile.open} className="card absolute right-0 z-50 mt-2 w-56 p-1.5 shadow-panel">
                <div className="border-b border-line px-3 py-2.5">
                  <p className="text-sm font-semibold text-ink">{currentUser.name}</p>
                  <p className="break-all text-xs text-muted">{currentUser.email}</p>
                </div>
                <Link to="/profile" onClick={() => profile.setOpen(false)} className="mt-1 block rounded px-3 py-2 text-sm text-ink hover:bg-line/40">{t('nav.profile')}</Link>
                <Link to="/settings" onClick={() => profile.setOpen(false)} className="block rounded px-3 py-2 text-sm text-ink hover:bg-line/40">{t('nav.settings')}</Link>
                <button type="button" onClick={() => { profile.setOpen(false); signOut(); navTo('/') }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-sm text-danger hover:bg-danger/5">
                  <LogOut className="h-4 w-4" />{t('nav.signOut')}
                </button>
              </div>
            </div>
          </div>
        </header>

        <main className="px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>

      <dialog
        ref={drawer}
        id={drawerId}
        aria-label={t(`nav.${role}Dashboard`)}
        onCancel={(event) => { event.preventDefault(); setMobileNav(false) }}
        onClick={(event) => { if (event.target === event.currentTarget) setMobileNav(false) }}
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-64 max-w-[85vw] overflow-y-auto overscroll-contain bg-surface p-0 text-ink backdrop:bg-black/50"
      >
        {mobileNav && <div className="min-h-full p-4">
          <div className="mb-4 flex justify-end">
            <button type="button" onClick={() => setMobileNav(false)} className="rounded p-3 text-muted hover:text-ink" aria-label={t('nav.closeNavigation')}><X className="h-5 w-5" /></button>
          </div>
          <SidebarContent nav={nav} role={role} onNavigate={() => setMobileNav(false)} />
        </div>}
      </dialog>

      <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-line bg-surface py-1.5 pb-[max(6px,env(safe-area-inset-bottom))] lg:hidden" aria-label={t('footer.quickLinks')}>
        {MOBILE_NAV.map((item) => {
          const to = item.label === 'nav.courses' && role !== 'student' ? '/courses' : item.to
          return <NavLink key={item.label} to={to} end={item.end} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 rounded px-2 py-1 text-[10px] font-medium sm:px-3', isActive ? 'text-brand-700' : 'text-muted')}>
            {item.icon}{t(item.label)}
          </NavLink>
          })}
      </nav>
      <div className="h-14 lg:hidden" />
    </div>
  )
}
