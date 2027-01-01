import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { BookOpen, Download, Star, TrendingUp, Users, Wallet } from 'lucide-react'
import { ResponsiveContainer, Tooltip, XAxis, YAxis, Line, LineChart, CartesianGrid } from 'recharts'
import { useLearning, type TeachingReport } from '../lib/api/learning'
import { useApp } from '../lib/store'
import type { AdminCourse } from '../lib/api/auth'
import { Button, LoadError, Loading, ProgressBar, Rating, StatCard } from '../components/ui'
import { formatAmount } from '../lib/utils'

function useInstructor() {
  const { currentUser } = useApp()
  const catalogue = useLearning<{ courses: AdminCourse[] }>('me/courses')
  const courses = catalogue.data?.courses ?? []
  const { data, error: reportError, request: reloadReport } = useLearning<TeachingReport>('me/teaching/report')
  const error = catalogue.error || reportError
  const students = data?.students ?? []
  const sales = data?.sales ?? []
  const myCourses = courses.map(course => ({
    ...course, studentCount: students.filter(s => s.courseId === course.id).length
  }))
  const months = [...new Set(sales.map(s => s.month))].sort().map(month => ({
    month, earnings: sales.filter(s => s.month === month).reduce((sum,s) => sum + s.earnings, 0)
  }))
  const total = sales.reduce((sum,s) => sum + s.earnings, 0)
  const instructor = currentUser && currentUser.role === 'instructor' ? currentUser : null
  const reload = () => { void catalogue.request(); void reloadReport() }
  return { instructor, myCourses, students, sales, total, months, reload, error, loading: !data || !catalogue.data }
}

export function InstructorDashboard() {
  const { instructor, myCourses, students, total: revenue, error, loading, reload } = useInstructor()
  const { t } = useTranslation()
  const nav = useNavigate()
  const safeCourses = myCourses ?? []
  const totalStudents = new Set(students.map(s => s.studentId)).size
  const growth = new Map<string, number>()
  for (const student of students) {
    const month = student.enrolledAt.slice(0,7)
    growth.set(month, (growth.get(month) ?? 0) + 1)
  }
  const avgRating = safeCourses.length ? safeCourses.reduce((a, c) => a + (c.rating ?? 0), 0) / safeCourses.length : 0

  if (error) return <LoadError message={error} onRetry={reload} />
  if (loading) return <Loading />
  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">{t('instrDash.welcomeBack', { name: instructor?.name ? instructor.name.split(' ')[0] : t('instrDash.instructor') })}</h1>
          <p className="mt-1 text-sm text-muted">{t('instrDash.performing')}</p>
        </div>
        <Button variant="primary" onClick={() => nav('/instructor/courses/new')}>{t('instrDash.createCourse')}</Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t('instrDash.totalStudents')} value={totalStudents.toLocaleString()} sub={t('instrDash.acrossCourses')} icon={<Users className="h-5 w-5" />} />
        <StatCard label={t('instrDash.courses')} value={safeCourses.length} sub={t('instrDash.published', { count: safeCourses.filter((c) => c.status === 'published').length })} icon={<BookOpen className="h-5 w-5" />} />
        <StatCard label={t('instrDash.revenue')} value={formatAmount(revenue)} sub={t('instrDash.allTime')} icon={<Wallet className="h-5 w-5" />} />
        <StatCard label={t('instrDash.avgRating')} value={avgRating.toFixed(1)} sub={t('instrDash.acrossCourses')} icon={<Star className="h-5 w-5" />} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h2 className="mb-4 font-semibold text-ink">{t('instrDash.enrollmentGrowth')}</h2>
          {myCourses.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted">{t('instrDash.noData')}</p>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={[...growth].reverse().map(([month,enrollments]) => ({ month,enrollments }))} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'rgb(var(--muted))' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: 'rgb(var(--muted))' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid rgb(var(--line))', backgroundColor: 'rgb(var(--surface))', color: 'rgb(var(--ink))', fontSize: 12 }} />
                <Line type="monotone" dataKey="enrollments" stroke="rgb(var(--brand-500))" strokeWidth={2.5} dot={{ r: 3, fill: 'rgb(var(--brand-500))' }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="card p-5">
          <h2 className="mb-4 font-semibold text-ink">{t('instrDash.coursePerformance')}</h2>
          <div className="space-y-5">
            {myCourses.slice(0, 4).map((c) => (
              <div key={c.id}>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="line-clamp-1 font-medium text-ink">{c.title}</span>
                  <span className="text-xs text-muted">{c.studentCount.toLocaleString()}</span>
                </div>
                <ProgressBar value={c.rating * 20} className="bg-line/70" />
              </div>
            ))}
          </div>
          <Button variant="outline" className="mt-6 w-full" onClick={() => nav('/instructor/analytics')}>{t('instrDash.viewAnalytics')}</Button>
        </div>
      </div>

      <div>
        <h2 className="mb-4 text-lg font-semibold text-ink">{t('instrDash.recentEnrollments')}</h2>
        {!students.length && <p className="card p-6 text-muted">{t('instrDash.noEnrollments')}</p>}
        {students.slice(0,5).map(s => <Link key={s.id} className="card mb-2 flex justify-between p-4" to="/instructor/students">
          <span>{s.name} · {s.title}</span><span>{new Date(s.enrolledAt).toLocaleDateString()}</span>
        </Link>)}
      </div>
    </div>
  )
}

export function InstructorStudents() {
  const { myCourses, students, error, loading, reload } = useInstructor()
  const { t } = useTranslation()
  const [courseId, setCourseId] = useState('all')
  const [search, setSearch] = useState('')
  const list = students.filter(s => (courseId === 'all' || courseId === s.courseId) &&
    `${s.name} ${s.title}`.toLowerCase().includes(search.trim().toLowerCase()))
  const exportCsv = () => {
    const escape = (value: string) => `"${value.replace(/^[=+@\-]/, "'$&").replace(/"/g, '""')}"`
    const rows = [['Student','Course','Progress','Status'], ...list.map(s => [s.name,s.title,`${s.progress}%`,s.status])]
    const csv = rows.map(row => row.map(escape).join(',')).join('\r\n')
    const link = document.createElement('a')
    link.download = 'enrollments.csv'
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    link.click()
    URL.revokeObjectURL(link.href)
  }

  if (error) return <LoadError message={error} onRetry={reload} />
  if (loading) return <Loading />
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">{t('instrDash.students')}</h1>
        <p className="mt-1 text-sm text-muted">{t('instrDash.manageStudents')}</p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input type="search" aria-label={t('instrDash.searchStudents')} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('instrDash.searchStudents')} className="input-base max-w-xs" />
        <select aria-label={t('common.course')} value={courseId} onChange={(e) => setCourseId(e.target.value)} className="input-base max-w-xs">
          <option value="all">{t('instrDash.allCourses')}</option>
          {myCourses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <Button variant="outline" className="sm:ml-auto" disabled={!list.length} onClick={exportCsv}><Download className="h-4 w-4" /> {t('instrDash.exportCsv')}</Button>
      </div>
      {list.length === 0 ? (
        <div className="card p-12 text-center text-sm text-muted">{t('instrDash.noStudents')}</div>
      ) : (
        <div className="card overflow-hidden">
          <div tabIndex={0} role="region" aria-label={t('instrDash.students')} className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-paper text-xs uppercase tracking-wide text-muted">
                  <th className="px-5 py-3 font-semibold">{t('instrDash.student')}</th>
                  <th className="px-5 py-3 font-semibold">{t('instrDash.course')}</th>
                  <th className="px-5 py-3 font-semibold">{t('instrDash.progress')}</th>
                  <th className="px-5 py-3 font-semibold">{t('instrDash.status')}</th>
                  <th className="px-5 py-3 text-right font-semibold">{t('instrDash.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.map(s => <tr key={s.id}>
                  <td className="px-5 py-3">{s.name}</td><td className="px-5 py-3">{s.title}</td>
                  <td className="px-5 py-3">{s.progress}%</td><td className="px-5 py-3">{t(s.status === 'completed' ? 'common.completed' : 'common.active')}</td>
                  <td className="px-5 py-3 text-right"><Link className="text-brand-700 underline" to={`/messages?peer=${s.studentId}`}>{t('instrDash.message')}</Link></td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

export function InstructorAnalytics() {
  const { myCourses, months, error, loading, reload } = useInstructor()
  const { t } = useTranslation()
  if (error) return <LoadError message={error} onRetry={reload} />
  if (loading) return <Loading />
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-ink">{t('instrDash.analytics')}</h1>
      <div className="card p-5">
        <h2 className="mb-4 font-semibold text-ink">{t('instrDash.revenueByMonth')}</h2>
        {!months.length && <p>{t('instrDash.noData')}</p>}
        {months.map(row => <div className="flex justify-between border-t border-line py-3" key={row.month}>
          <span>{row.month}</span><strong>{formatAmount(row.earnings)}</strong>
        </div>)}
      </div>
      <div className="card p-5">
        <h2 className="mb-4 font-semibold text-ink">{t('instrDash.courseRatings')}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {myCourses.map((c) => (
            <div key={c.id} className="rounded-card border border-line p-4">
              <p className="line-clamp-1 text-sm font-medium text-ink">{c.title}</p>
              <div className="mt-2 flex items-center gap-2"><Rating value={c.rating} size="xs" /><span className="text-xs text-muted">{t('instrDash.reviews', { count: c.reviewCount })}</span></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function InstructorEarnings() {
  const { myCourses, months, sales, total, error, loading, reload } = useInstructor()
  const { t } = useTranslation()
  const thisMonth = months.find(m => m.month === new Date().toISOString().slice(0,7))?.earnings ?? 0
  const rows = [...new Set([...myCourses.map(c => c.id), ...sales.map(s => s.courseId)])].map(id => {
    const course = myCourses.find(c => c.id === id)
    const orders = sales.filter(s => s.courseId === id)
    return { id, title: course?.title ?? orders[0]?.title, thumbnail: course?.thumbnail, studentCount: course?.studentCount ?? 0,
      gross: orders.reduce((sum,s) => sum + s.gross,0), earnings: orders.reduce((sum,s) => sum + s.earnings,0) }
  })
  if (error) return <LoadError message={error} onRetry={reload} />
  if (loading) return <Loading />
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-ink">{t('instrDash.earnings')}</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label={t('instrDash.totalEarnings')} value={formatAmount(total)} sub={t('instrDash.allTime')} icon={<Wallet className="h-5 w-5" />} />
        <StatCard label={t('instrDash.thisMonth')} value={formatAmount(thisMonth)} icon={<TrendingUp className="h-5 w-5" />} />
      </div>
      <div className="card overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-12 text-center text-sm text-muted">{t('instrDash.noData')}</div>
        ) : (
          <div tabIndex={0} role="region" aria-label={t('instrDash.earnings')} className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-paper text-xs uppercase tracking-wide text-muted">
                  <th className="px-5 py-3 font-semibold">{t('instrDash.course')}</th>
                  <th className="px-5 py-3 font-semibold">{t('instrDash.enrollments')}</th>
                  <th className="px-5 py-3 font-semibold">{t('instrDash.revenue')}</th>
                  <th className="px-5 py-3 font-semibold">{t('instrDash.yourShare')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((c) => (
                  <tr key={c.id} className="hover:bg-paper/60">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        {c.thumbnail ? <img src={c.thumbnail} alt="" className="h-10 w-16 shrink-0 rounded object-cover" /> : <span className="h-10 w-16 shrink-0 rounded bg-brand-900" />}
                        <span className="font-medium text-ink">{c.title}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-muted">{c.studentCount.toLocaleString()}</td>
                    <td className="px-5 py-3 text-muted">{formatAmount(c.gross)}</td>
                    <td className="px-5 py-3 font-semibold text-success">{formatAmount(c.earnings)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
