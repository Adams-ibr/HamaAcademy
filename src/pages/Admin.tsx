import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Award, Banknote, BookOpen, CheckCircle2, GraduationCap, Megaphone, ShoppingBag, TrendingUp, UserCog, Users } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApp } from '../lib/store'
import { adminApi, courseApi, getStoredToken, studentApi } from '../lib/api/auth'
import { Avatar, Badge, LoadError, Loading, ProgressBar, StatCard } from '../components/ui'
import { formatAmount } from '../lib/utils'

interface Stats {
  users: number
  students: number
  instructors: number
  revenue: number
  courses: number
  certificates: number
  growth: { m: string; count: number }[]
  enrollmentsTotal: number
  enrollmentsCompleted: number
}

const SOURCES = {
  payments: (token: string) => adminApi.getPayments(token).then((r) => ({ revenue: r?.netRevenue ?? 0 })),
  users: (token: string) => adminApi.listUsers(token, { page: 1, perPage: 1 }).then((r) => ({ users: r?.total ?? 0 })),
  students: (token: string) => adminApi.listUsers(token, { page: 1, perPage: 1, role: 'student' }).then((r) => ({ students: r?.total ?? 0 })),
  instructors: (token: string) => adminApi.listUsers(token, { page: 1, perPage: 1, role: 'instructor' }).then((r) => ({ instructors: r?.total ?? 0 })),
  courses: (token: string) => courseApi.listCourses(token, { page: 1, perPage: 1, status: 'all' }).then((r) => ({ courses: r?.total ?? 0 })),
  certificates: (token: string) => adminApi.listCertificates(token).then((r) => ({ certificates: r?.certificates?.length ?? 0 })),
  analytics: (token: string) => adminApi.getAnalytics(token).then((r) => ({
    growth: r?.users?.monthly ?? [],
    enrollmentsTotal: r?.enrollments?.total ?? 0,
    enrollmentsCompleted: r?.enrollments?.completed ?? 0
  }))
} satisfies Record<string, (token: string) => Promise<Partial<Stats>>>
type Source = keyof typeof SOURCES

export function AdminDashboard() {
  const { t } = useTranslation()
  const nav = useNavigate()
  // Each request fills its own cards, so one failure leaves the rest of the page working.
  const [stats, setStats] = useState<Partial<Stats>>({})
  const [failed, setFailed] = useState<Partial<Record<Source, boolean>>>({})
  const mounted = useRef(true)

  const load = useCallback((source: Source) => {
    const token = getStoredToken()
    if (!token) return
    setFailed((f) => ({ ...f, [source]: false }))
    SOURCES[source](token)
      .then((part) => { if (mounted.current) setStats((s) => ({ ...s, ...part })) })
      .catch(() => { if (mounted.current) setFailed((f) => ({ ...f, [source]: true })) })
  }, [])

  useEffect(() => {
    mounted.current = true
    ;(Object.keys(SOURCES) as Source[]).forEach(load)
    return () => { mounted.current = false }
  }, [load])

  const card = (source: Source, value: number | undefined, props: { label: string; sub: string; icon: ReactNode }, format = (n: number) => n.toLocaleString()) =>
    failed[source]
      ? <LoadError compact message={`${props.label}: ${t('common.loadFailed')}`} onRetry={() => load(source)} />
      : <StatCard {...props} value={value === undefined ? '—' : format(value)} />

  const enrollmentsTotal = stats.enrollmentsTotal ?? 0
  const enrollmentsCompleted = stats.enrollmentsCompleted ?? 0
  const completionRate = enrollmentsTotal ? Math.round(enrollmentsCompleted / enrollmentsTotal * 100) : 0
  const growth = useMemo(() => stats.growth?.map((m) => ({ month: m.m, count: m.count })) ?? [], [stats.growth])

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">{t('admin.platformDashboard')}</h1>
        <p className="mt-1 text-sm text-muted">{t('admin.platformDesc')}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {card('users', stats.users, { label: t('admin.totalUsers'), sub: t('admin.registered'), icon: <Users className="h-5 w-5" /> })}
        {card('students', stats.students, { label: t('admin.students'), sub: t('admin.activeLearners'), icon: <GraduationCap className="h-5 w-5" /> })}
        {card('instructors', stats.instructors, { label: t('admin.instructors'), sub: t('admin.plusNewThisMonth'), icon: <UserCog className="h-5 w-5" /> })}
        {card('payments', stats.revenue, { label: t('admin.revenue'), sub: t('admin.allTime'), icon: <Banknote className="h-5 w-5" /> }, formatAmount)}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {card('courses', stats.courses, { label: t('admin.courses'), sub: t('admin.publishedCount'), icon: <BookOpen className="h-5 w-5" /> })}
        {card('analytics', stats.enrollmentsTotal, { label: t('admin.enrollments'), sub: t('admin.platformWide'), icon: <TrendingUp className="h-5 w-5" /> })}
        {card('certificates', stats.certificates, { label: t('admin.certificatesIssued'), sub: t('admin.issuedAllTime'), icon: <Award className="h-5 w-5" /> })}
        {card('analytics', stats.enrollmentsTotal === undefined ? undefined : completionRate, { label: t('admin.completionRate'), sub: t('admin.acrossAll'), icon: <CheckCircle2 className="h-5 w-5" /> }, (n) => `${n}%`)}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h2 className="mb-4 font-semibold text-ink">{t('admin.userGrowth')}</h2>
          {failed.analytics ? <LoadError onRetry={() => load('analytics')} /> : !stats.growth ? <Loading /> : growth.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted">{t('admin.noData')}</p>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={growth} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="userg" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="rgb(var(--brand-500))" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="rgb(var(--brand-500))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'rgb(var(--muted))' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: 'rgb(var(--muted))' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid rgb(var(--line))', backgroundColor: 'rgb(var(--surface))', color: 'rgb(var(--ink))', fontSize: 12 }} />
                <Area type="monotone" dataKey="count" stroke="rgb(var(--brand-500))" strokeWidth={2} fill="url(#userg)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="card p-5">
          <h2 className="mb-4 font-semibold text-ink">{t('admin.quickActions')}</h2>
          <div className="space-y-2">
            {[
              { label: t('admin.reviewPending'), to: '/admin/courses', icon: <BookOpen className="h-4 w-4" /> },
              { label: t('admin.manageUsers'), to: '/admin/users', icon: <UserCog className="h-4 w-4" /> },
              { label: t('admin.viewRecentOrders'), to: '/admin/orders', icon: <ShoppingBag className="h-4 w-4" /> },
              { label: t('admin.postAnnouncement'), to: '/admin/announcements', icon: <Megaphone className="h-4 w-4" /> }
            ].map((a) => (
              <button key={a.label} onClick={() => nav(a.to)} className="flex w-full items-center gap-3 rounded-card border border-line p-3 text-left text-sm font-medium text-ink hover:border-brand-300 hover:text-brand-700">
                <span className="text-brand-700">{a.icon}</span> {a.label}
              </button>
            ))}
          </div>
          <p className="mt-5 text-xs text-muted">{t('admin.activityUp')}</p>
        </div>
      </div>
    </div>
  )
}

const ROLE_COLORS: Record<string, 'brand' | 'success' | 'warning' | 'danger' | 'ink'> = {
  admin: 'danger', instructor: 'brand', student: 'success', support: 'warning'
}

export function AdminEnrollments() {
  const { toast } = useApp()
  const { t } = useTranslation()
  const nav = useNavigate()
  const [remote, setRemote] = useState<{
    id: string
    userId: string
    studentName: string
    courseId: string
    courseTitle: string
    courseThumbnail?: string
    enrolledAt: string
    progress: number
    status: string
    pricePaid: number
  }[] | null>(null)

  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const token = getStoredToken()
    if (!token) return
    let cancelled = false
    setFailed(false)
    studentApi.listAdminEnrollments(token)
      .then((res) => { if (!cancelled) setRemote(res.enrollments) })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [attempt])

  const rows = remote ?? []

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-ink">{t('admin.enrollments')}</h1>
      {failed ? <LoadError onRetry={() => setAttempt((n) => n + 1)} /> : !remote ? <Loading /> : rows.length === 0 ? (
        <div className="card p-12 text-center text-sm text-muted">{t('admin.noData')}</div>
      ) : (
        <div className="card overflow-hidden">
          <div tabIndex={0} role="region" aria-label={t('admin.enrollments')} className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-paper text-xs uppercase tracking-wide text-muted">
                  <th className="px-5 py-3 font-semibold">{t('admin.students')}</th>
                  <th className="px-5 py-3 font-semibold">{t('admin.courses')}</th>
                  <th className="px-5 py-3 font-semibold">{t('admin.date')}</th>
                  <th className="px-5 py-3 font-semibold">{t('admin.progress')}</th>
                  <th className="px-5 py-3 font-semibold">{t('admin.status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((en) => (
                  <tr key={en.id} className="hover:bg-paper/60">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <Avatar name={en.studentName} size="xs" />
                        <span className="font-medium text-ink">{en.studentName}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-muted">{en.courseTitle || en.courseId}</td>
                    <td className="px-5 py-3 text-muted">{new Date(en.enrolledAt).toLocaleDateString()}</td>
                    <td className="px-5 py-3">
                      <div className="flex w-28 items-center gap-2">
                        <ProgressBar value={en.progress} className="flex-1" />
                        <span className="text-xs text-muted">{en.progress}%</span>
                      </div>
                    </td>
                    <td className="px-5 py-3"><Badge color={en.status === 'completed' ? 'success' : 'brand'}>{t(en.status === 'completed' ? 'common.completed' : 'common.active')}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}