import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router'
import { MotionConfig } from 'framer-motion'
import { AppProvider, useApp } from '../lib/store'
import { useTranslation } from 'react-i18next'
import { homePath, safeNext, withNext } from '../lib/utils'
import i18n from '../lib/i18n'
import { warmCatalogue } from '../lib/catalogueData'
import { LoadError } from '../components/ui'
import { CatalogueShell } from '../components/CatalogueShell'
import { Navbar } from '../components/Navbar'
import { Footer } from '../components/Footer'
import { ToastHost } from '../components/toast'
import type { NavItem } from '../layouts/PortalLayout'

const Landing = lazy(() => import('./Landing'))
const PortalLayout = lazy(() => import('../layouts/PortalLayout').then(m => ({ default: m.PortalLayout })))
const Courses = lazy(() => {
  warmCatalogue(window.location.search)
  return import('./Courses')
})
const CourseDetails = lazy(() => import('./CourseDetails'))
const Login = lazy(() => import('./Login'))
const Register = lazy(() => import('./Register'))
const ForgotPassword = lazy(() => import('./Auth'))
const ResetPassword = lazy(() => import('./Auth').then(m => ({ default: m.ResetPassword })))
const VerifyEmail = lazy(() => import('./VerifyEmail'))
const StudentDashboard = lazy(() => import('./StudentDashboard'))
const MyLearning = lazy(() => import('./Student'))
const Wishlist = lazy(() => import('./Student').then(m => ({ default: m.Wishlist })))
const Certificates = lazy(() => import('./Student').then(m => ({ default: m.Certificates })))
const Orders = lazy(() => import('./Student').then(m => ({ default: m.Orders })))
const CertificateDetail = lazy(() => import('./Certificates').then(m => ({ default: m.CertificateDetail })))
const VerifyCertificate = lazy(() => import('./Certificates').then(m => ({ default: m.VerifyCertificate })))
const Assessments = lazy(() => import('./Assessments').then(m => ({ default: m.Assessments })))
const AssessmentPlayer = lazy(() => import('./Assessments').then(m => ({ default: m.AssessmentPlayer })))
const Assignments = lazy(() => import('./Assignments'))
const LearningPlayer = lazy(() => import('./LearningPlayer'))
const CourseStudy = lazy(() => import('./CourseStudy'))
const Calendar = lazy(() => import('./Calendar'))
const Messages = lazy(() => import('./Messages'))
const NotificationsPage = lazy(() => import('./Notifications'))
const ProfilePage = lazy(() => import('./Profile'))
const SettingsPage = lazy(() => import('./Settings'))
const Community = lazy(() => import('./Community'))
const Checkout = lazy(() => import('./Checkout'))
const Search = lazy(() => import('./Search'))
const About = lazy(() => import('./Marketing').then(m => ({ default: m.About })))
const Blog = lazy(() => import('./Marketing').then(m => ({ default: m.Blog })))
const BlogPost = lazy(() => import('./Marketing').then(m => ({ default: m.BlogPost })))
const InstructorProfile = lazy(() => import('./Marketing').then(m => ({ default: m.InstructorProfile })))
const Instructors = lazy(() => import('./Marketing').then(m => ({ default: m.Instructors })))
const Pricing = lazy(() => import('./Marketing').then(m => ({ default: m.Pricing })))
const Support = lazy(() => import('./Marketing').then(m => ({ default: m.Support })))
const LegalPage = lazy(() => import('./Legal'))
const DeleteAccount = lazy(() => import('./DeleteAccount'))
const InstructorDashboard = lazy(() => import('./Instructor').then(m => ({ default: m.InstructorDashboard })))
const InstructorStudents = lazy(() => import('./Instructor').then(m => ({ default: m.InstructorStudents })))
const InstructorAnalytics = lazy(() => import('./Instructor').then(m => ({ default: m.InstructorAnalytics })))
const InstructorEarnings = lazy(() => import('./Instructor').then(m => ({ default: m.InstructorEarnings })))
const InstructorCourses = lazy(() => import('./InstructorCourses').then(m => ({ default: m.InstructorCourses })))
const CourseStudio = lazy(() => import('./CourseStudio'))
const AdminDashboard = lazy(() => import('./Admin').then(m => ({ default: m.AdminDashboard })))
const AdminEnrollments = lazy(() => import('./Admin').then(m => ({ default: m.AdminEnrollments })))
const AdminUsers = lazy(() => import('./AdminUsers'))
const AdminInstructors = lazy(() => import('./AdminInstructors'))
const AdminCourses = lazy(() => import('./AdminCourses'))
const AdminCategories = lazy(() => import('./AdminCategories'))
const AdminCertificates = lazy(() => import('./Admin2').then(m => ({ default: m.AdminCertificates })))
const AdminOrders = lazy(() => import('./Admin2').then(m => ({ default: m.AdminOrders })))
const AdminPayments = lazy(() => import('./Admin2').then(m => ({ default: m.AdminPayments })))
const AdminAnnouncements = lazy(() => import('./Admin2').then(m => ({ default: m.AdminAnnouncements })))
const AdminReports = lazy(() => import('./Admin2').then(m => ({ default: m.AdminReports })))
const AdminAnalytics = lazy(() => import('./Admin2').then(m => ({ default: m.AdminAnalytics })))
const AdminSettings = lazy(() => import('./Admin2').then(m => ({ default: m.AdminSettings })))

class RouteBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <main className="container-page py-20 text-center">
      <p role="alert">{i18n.t('common.loadFailed')}</p>
      <button className="btn-primary mt-4" onClick={() => window.location.reload()}>{i18n.t('common.reload')}</button>
    </main>
  }
}

function AuthLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-paper">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-brand-500" />
    </div>
  )
}

function SessionError() {
  const { retrySession, signOut } = useApp()
  const { t } = useTranslation()
  return (
    <main className="container-page py-20 text-center">
      <LoadError message={t('common.networkError')} onRetry={retrySession} />
      <button className="btn-ghost mt-4" onClick={signOut}>{t('nav.signOut')}</button>
    </main>
  )
}

function LoginRedirect() {
  const { signedOut } = useApp()
  const { pathname, search, hash } = useLocation()
  if (signedOut) return <Navigate to="/" replace />
  return <Navigate to={withNext('/login', pathname + search + hash)} replace />
}

function RequireAuth() {
  const { currentUser, authStatus } = useApp()
  if (authStatus === 'loading') return <AuthLoader />
  if (authStatus === 'error') return <SessionError />
  if (!currentUser) return <LoginRedirect />
  return <Outlet />
}

function RequireRole({ role }: { role: string }) {
  const { currentUser, authStatus } = useApp()
  if (authStatus === 'loading') return <AuthLoader />
  if (authStatus === 'error') return <SessionError />
  if (!currentUser) return <LoginRedirect />
  if (currentUser.role !== role && currentUser.role !== 'admin') return <Navigate to={homePath(currentUser.role)} replace />
  return <Outlet />
}

function PublicOnly() {
  const { currentUser, authStatus } = useApp()
  const location = useLocation()
  if (authStatus === 'loading') return <AuthLoader />
  // Still signed in as far as we know, so a login form would be wrong.
  if (authStatus === 'error') return <SessionError />
  if (currentUser) {
    const next = safeNext(new URLSearchParams(location.search).get('next'))
    return <Navigate to={next ?? homePath(currentUser.role)} replace />
  }
  return <Outlet />
}

function PublicLayout() {
  const { signedOut, clearSignedOut } = useApp()
  const { pathname } = useLocation()
  const catalogue = /^\/(courses|categories)\/?$/i.test(pathname)
  // They have left the guarded page, so later visits ask for a login as usual.
  useEffect(() => { if (signedOut) clearSignedOut() }, [signedOut, clearSignedOut])
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="flex-1">
        <Suspense fallback={catalogue ? <CatalogueShell /> : <PublicPageLoading />}>
          <Outlet />
        </Suspense>
      </main>
      <Footer />
    </div>
  )
}

function PublicPageLoading() {
  const { t } = useTranslation()
  return <div role="status" className="container-page flex min-h-screen items-center justify-center py-12 text-muted">{t('common.loading')}</div>
}

function ScrollToTop() {
  const { pathname, search, state } = useLocation()
  // Filters change the address too, but must stay where the visitor is using them.
  const keep = !!(state as { keepScroll?: boolean } | null)?.keepScroll
  useEffect(() => { if (!keep) window.scrollTo(0, 0) }, [pathname, search, keep])
  return null
}

const ROUTE_META: { test: RegExp; title: string; description: string }[] = [
  { test: /^\/$/, title: 'Hama Academy — Learn Without Limits. Build Skills That Matter.', description: 'Learn practical skills with expert-led courses, assessments and verifiable certificates on Hama Academy.' },
  { test: /^\/(courses|categories)\/?$/, title: 'Courses — Hama Academy', description: 'Browse expert-led courses in business, technology, design and more on Hama Academy.' },
  { test: /^\/courses\/[^/]+\/?$/, title: 'Course Details — Hama Academy', description: 'Explore course curriculum, outcomes, assessments and enrolment options on Hama Academy.' },
  { test: /^\/instructors\/?$/, title: 'Instructors — Hama Academy', description: 'Meet the instructors teaching practical, career-focused courses on Hama Academy.' },
  { test: /^\/instructors\/[^/]+\/?$/, title: 'Instructor Profile — Hama Academy', description: 'Learn about an instructor and their courses on Hama Academy.' },
  { test: /^\/pricing\/?$/, title: 'Pricing — Hama Academy', description: 'Compare Hama Academy learning plans and course pricing.' },
  { test: /^\/about\/?$/, title: 'About — Hama Academy', description: 'Learn about Hama Academy’s mission, team and approach to practical learning.' },
  { test: /^\/blog\/?$/, title: 'Learning Resources — Hama Academy', description: 'Read guides, insights and updates from Hama Academy.' },
  { test: /^\/blog\/[^/]+\/?$/, title: 'Article — Hama Academy', description: 'Read an article from Hama Academy.' },
  { test: /^\/(support|contact)\/?$/, title: 'Support — Hama Academy', description: 'Find help, FAQs and contact options for Hama Academy.' },
  { test: /^\/privacy\/?$/, title: 'Privacy Policy — Hama Academy', description: 'How Hama Academy collects, uses, shares and protects personal data.' },
  { test: /^\/terms\/?$/, title: 'Terms of Service — Hama Academy', description: 'The terms that govern use of Hama Academy courses and services.' },
  { test: /^\/delete-account\/?$/, title: 'Delete Account — Hama Academy', description: 'Request deletion of your Hama Academy account and personal data.' },
  { test: /^\/login\/?$/, title: 'Sign In — Hama Academy', description: 'Sign in to your Hama Academy account.' },
  { test: /^\/register\/?$/, title: 'Create Account — Hama Academy', description: 'Create a Hama Academy account and start learning.' },
  { test: /^\/verify-email\/?$/, title: 'Verify Email — Hama Academy', description: 'Confirm your email address for Hama Academy.' },
  { test: /^\/reset-password\/?$/, title: 'Reset Password — Hama Academy', description: 'Choose a new password for your Hama Academy account.' },
  { test: /^\/verify-certificate(?:\/.*)?\/?$/, title: 'Verify Certificate — Hama Academy', description: 'Verify a Hama Academy certificate.' },
  { test: /^\/search\/?$/, title: 'Search — Hama Academy', description: 'Search courses and learning resources on Hama Academy.' },
  { test: /^\/admin(?:\/.*)?\/?$/, title: 'Admin — Hama Academy', description: 'Hama Academy platform administration.' },
  { test: /^\/instructor(?:\/.*)?\/?$/, title: 'Instructor — Hama Academy', description: 'Hama Academy instructor workspace.' },
  { test: /^\/discover\/?$/, title: 'Discover Courses — Hama Academy', description: 'Explore courses inside your Hama Academy student dashboard.' },
  { test: /^\/discover\/[^/]+\/?$/, title: 'Course Details — Hama Academy', description: 'Explore course curriculum, outcomes, assessments and enrolment options inside your student dashboard.' },
  { test: /^\/(dashboard|my-learning|wishlist|certificates|orders|assignments|assessments|calendar|messages|community|profile|settings|notifications|checkout|learning)(?:\/.*)?\/?$/, title: 'Hama Academy', description: 'Your learning workspace on Hama Academy.' }
]

function RouteMeta() {
  const { pathname } = useLocation()
  useEffect(() => {
    const meta = ROUTE_META.find((entry) => entry.test.test(pathname)) ?? { title: 'Hama Academy', description: 'Practical courses, assessments and certificates on Hama Academy.' }
    document.title = meta.title
    const set = (selector: string, attrs: Record<string, string>) => {
      let element = document.head.querySelector(selector) as HTMLMetaElement | HTMLLinkElement | null
      if (!element) {
        element = document.createElement(selector.includes('rel=') ? 'link' : 'meta')
        document.head.appendChild(element)
      }
      for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value)
    }
    set('meta[name="description"]', { name: 'description', content: meta.description })
    set('meta[property="og:title"]', { property: 'og:title', content: meta.title })
    set('meta[property="og:description"]', { property: 'og:description', content: meta.description })
    set('meta[property="og:url"]', { property: 'og:url', content: `https://www.hamaacademy.com${pathname}` })
    set('meta[name="twitter:title"]', { name: 'twitter:title', content: meta.title })
    set('meta[name="twitter:description"]', { name: 'twitter:description', content: meta.description })
    set('link[rel="canonical"]', { rel: 'canonical', href: `https://www.hamaacademy.com${pathname}` })
  }, [pathname])
  return null
}

function MobileCheckout() {
  const { t } = useTranslation()
  return (
    <section className="container-page space-y-5 py-20 text-center">
      <h1 className="font-display text-2xl font-bold">{t('checkout.returnTitle')}</h1>
      <p>{t('checkout.returnBody')}</p>
      <a href="hamaacademy://checkout" className="btn-primary">{t('checkout.openApp')}</a>
    </section>
  )
}

function NotFound() {
  const nav = useNavigate()
  const { t } = useTranslation()
  return (
    <main className="container-page py-24 text-center">
      <p className="font-display text-6xl font-bold text-brand-700">404</p>
      <h1 className="mt-4 font-display text-2xl font-bold text-ink">{t('common.pageNotFound')}</h1>
      <p className="mt-2 text-muted">{t('common.pageNotFoundBody')}</p>
      <button onClick={() => nav('/')} className="btn-primary mt-6">{t('common.backToHome')}</button>
    </main>
  )
}

const I = (p: string, opts = ''): React.ReactNode => <svg className={`h-4 w-4 ${opts}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={p} /></svg>

const NAV_ICONS = {
  dash: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15zM4 19.5V6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  heart: 'M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z',
  cert: 'M12 2a6 6 0 0 0-4 10.47V22l4-2 4 2v-9.53A6 6 0 0 0 12 2z',
  assign: 'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 5a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1M9 5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1m-6 9 2 2 4-4',
  assess: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  cal: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  msg: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  plus: 'M12 5v14M5 12h14',
  chart: 'M3 3v18h18M7 12h3v6H7zM13 8h3v10h-3zM18 5h3v13h-3z',
  wallet: 'M21 12V7H5a2 2 0 0 1 0-4h14v4M3 5v14a2 2 0 0 0 2 2h16v-5M18 12a2 2 0 0 0 0 4h4v-4z',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  tag: 'M20.59 13.41 11 3H3v8l10.41 10.41a2 2 0 0 0 2.83 0l4.17-4.17a2 2 0 0 0 0-2.83zM7 7h.01',
  cart: 'M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM20 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6',
  card: 'M2 5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 10h20',
  megaphone: 'M3 11v2a1 1 0 0 0 1 1h3l4 4V6l-4 4H4a1 1 0 0 0-1 1zM14 10a4 4 0 0 1 0 6M18 8a8 8 0 0 1 0 8',
  report: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'
}

const STUDENT_NAV: NavItem[] = [
  { label: 'nav.dashboard', to: '/dashboard', icon: I(NAV_ICONS.dash), end: true },
  { label: 'nav.myLearning', to: '/my-learning', icon: I(NAV_ICONS.book) },
  { label: 'nav.discover', to: '/discover', icon: I(NAV_ICONS.search) },
  { label: 'nav.wishlist', to: '/wishlist', icon: I(NAV_ICONS.heart) },
  { label: 'nav.certificates', to: '/certificates', icon: I(NAV_ICONS.cert) },
  { label: 'nav.orders', to: '/orders', icon: I(NAV_ICONS.cart) },
  { label: 'nav.assignments', to: '/assignments', icon: I(NAV_ICONS.assign) },
  { label: 'nav.assessments', to: '/assessments', icon: I(NAV_ICONS.assess) },
  { label: 'nav.calendar', to: '/calendar', icon: I(NAV_ICONS.cal) },
  { label: 'nav.messages', to: '/messages', icon: I(NAV_ICONS.msg) },
  { label: 'nav.community', to: '/community', icon: I(NAV_ICONS.users) }
]

const INSTRUCTOR_NAV: NavItem[] = [
  { label: 'nav.dashboard', to: '/instructor', icon: I(NAV_ICONS.dash), end: true },
  { label: 'nav.myCourses', to: '/instructor/courses', icon: I(NAV_ICONS.book) },
  { label: 'nav.createCourse', to: '/instructor/courses/new', icon: I(NAV_ICONS.plus) },
  { label: 'nav.students', to: '/instructor/students', icon: I(NAV_ICONS.users) },
  { label: 'nav.assignments', to: '/instructor/assignments', icon: I(NAV_ICONS.assign) },
  { label: 'nav.community', to: '/community', icon: I(NAV_ICONS.users) },
  { label: 'nav.analytics', to: '/instructor/analytics', icon: I(NAV_ICONS.chart) },
  { label: 'nav.earnings', to: '/instructor/earnings', icon: I(NAV_ICONS.wallet) },
  { label: 'nav.messages', to: '/messages', icon: I(NAV_ICONS.msg) }
]

const ADMIN_NAV: NavItem[] = [
  { label: 'nav.dashboard', to: '/admin', icon: I(NAV_ICONS.dash), end: true },
  { label: 'nav.users', to: '/admin/users', icon: I(NAV_ICONS.user) },
  { label: 'nav.instructors', to: '/admin/instructors', icon: I(NAV_ICONS.users) },
  { label: 'nav.courses', to: '/admin/courses', icon: I(NAV_ICONS.book) },
  { label: 'nav.categories', to: '/admin/categories', icon: I(NAV_ICONS.tag) },
  { label: 'nav.enrollments', to: '/admin/enrollments', icon: I(NAV_ICONS.users) },
  { label: 'nav.certificates', to: '/admin/certificates', icon: I(NAV_ICONS.cert) },
  { label: 'nav.orders', to: '/admin/orders', icon: I(NAV_ICONS.cart) },
  { label: 'nav.payments', to: '/admin/payments', icon: I(NAV_ICONS.card) },
  { label: 'nav.announcements', to: '/admin/announcements', icon: I(NAV_ICONS.megaphone) },
  { label: 'nav.reports', to: '/admin/reports', icon: I(NAV_ICONS.report) },
  { label: 'nav.analytics', to: '/admin/analytics', icon: I(NAV_ICONS.chart) },
  { label: 'nav.adminSettings', to: '/admin/settings', icon: I(NAV_ICONS.settings) }
]

export default function App() {
  return (
    <AppProvider>
      <MotionConfig reducedMotion="user">
        <ScrollToTop />
        <RouteMeta />
        <RouteBoundary>
        <Suspense fallback={<AuthLoader />}>
        <Routes>
          <Route element={<PublicLayout />}>
          <Route path="/" element={<Landing />} />
          <Route path="/courses" element={<Courses />} />
          <Route path="/courses/:slug" element={<CourseDetails />} />
          <Route path="/categories" element={<Courses />} />
          <Route path="/instructors" element={<Instructors />} />
          <Route path="/instructors/:id" element={<InstructorProfile />} />
          <Route path="/pricing" element={<Pricing />} />
          <Route path="/about" element={<About />} />
          <Route path="/blog" element={<Blog />} />
          <Route path="/blog/:slug" element={<BlogPost />} />
          <Route path="/support" element={<Support />} />
          <Route path="/contact" element={<Navigate to="/support" replace />} />
          <Route path="/verify-certificate" element={<VerifyCertificate />} />
          <Route path="/mobile-checkout" element={<MobileCheckout />} />
          <Route path="/verify-certificate/:id" element={<VerifyCertificate />} />
          <Route path="/search" element={<Search />} />
          <Route path="/terms" element={<LegalPage title="footer.terms" />} />
          <Route path="/privacy" element={<LegalPage title="footer.privacy" />} />
          <Route path="/delete-account" element={<DeleteAccount />} />
        </Route>

        <Route element={<PublicOnly />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
        </Route>

        {/* Reached from emailed links, so they must work whether or not someone is logged in. */}
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />

        <Route element={<RequireAuth />}>
          <Route path="/checkout" element={<main><Checkout /></main>} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route element={<PortalLayout nav={STUDENT_NAV} role="student" />}>
            <Route path="/dashboard" element={<StudentDashboard />} />
            <Route path="/discover" element={<Courses embedded />} />
            <Route path="/discover/:slug" element={<CourseDetails embedded />} />
            <Route path="/community" element={<Community />} />
            <Route path="/my-learning" element={<MyLearning />} />
            <Route path="/wishlist" element={<Wishlist />} />
            <Route path="/certificates" element={<Certificates />} />
            <Route path="/certificates/:id" element={<CertificateDetail />} />
            <Route path="/orders" element={<Orders />} />
            <Route path="/assignments" element={<Assignments />} />
            <Route path="/assessments" element={<Assessments />} />
            <Route path="/assessments/:id" element={<AssessmentPlayer />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/messages" element={<Messages />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/learning/:courseId" element={<CourseStudy />} />
            <Route path="/learning/:courseId/:lessonId" element={<LearningPlayer />} />
          </Route>
        </Route>

        <Route element={<RequireRole role="instructor" />}>
          <Route element={<PortalLayout nav={INSTRUCTOR_NAV} role="instructor" />}>
            <Route path="/instructor" element={<InstructorDashboard />} />
            <Route path="/instructor/courses" element={<InstructorCourses />} />
            <Route path="/instructor/courses/new" element={<CourseStudio />} />
            <Route path="/instructor/courses/:id/edit" element={<CourseStudio />} />
            <Route path="/instructor/students" element={<InstructorStudents />} />
            <Route path="/instructor/assignments" element={<Assignments teaching />} />
            <Route path="/instructor/analytics" element={<InstructorAnalytics />} />
            <Route path="/instructor/earnings" element={<InstructorEarnings />} />
          </Route>
        </Route>

        <Route element={<RequireRole role="admin" />}>
          <Route element={<PortalLayout nav={ADMIN_NAV} role="admin" />}>
            <Route path="/admin" element={<AdminDashboard />} />
            <Route path="/admin/users" element={<AdminUsers />} />
            <Route path="/admin/instructors" element={<AdminInstructors />} />
            <Route path="/admin/courses" element={<AdminCourses />} />
            <Route path="/admin/categories" element={<AdminCategories />} />
            <Route path="/admin/enrollments" element={<AdminEnrollments />} />
            <Route path="/admin/certificates" element={<AdminCertificates />} />
            <Route path="/admin/orders" element={<AdminOrders />} />
            <Route path="/admin/payments" element={<AdminPayments />} />
            <Route path="/admin/announcements" element={<AdminAnnouncements />} />
            <Route path="/admin/reports" element={<AdminReports />} />
            <Route path="/admin/analytics" element={<AdminAnalytics />} />
            <Route path="/admin/settings" element={<AdminSettings />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
        </RouteBoundary>
        <ToastHost />
      </MotionConfig>
    </AppProvider>
  )
}
