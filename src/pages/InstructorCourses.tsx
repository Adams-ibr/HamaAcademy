import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { useApp } from '../lib/store'
import { getStoredToken, studentApi, type AdminCourse } from '../lib/api/auth'
import { Badge, Button, LoadError, Loading, Tabs } from '../components/ui'
import { errorMessage } from '../lib/errorMessage'
import { learningRequest } from '../lib/api/learning'

export function InstructorCourses() {
  const { t } = useTranslation()
  const { toast, currentUser } = useApp()
  const nav = useNavigate()
  const [tab, setTab] = useState('all')
  const [myCourses, setMyCourses] = useState<AdminCourse[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [saving, setSaving] = useState(false)

  const changeStatus = async (course: AdminCourse) => {
    setSaving(true)
    try {
      const { courses } = await learningRequest<{ courses: AdminCourse[] }>('me/teaching/status', {
        id: course.id, status: ['published','pending'].includes(course.status) ? 'draft' : 'pending'
      })
      setMyCourses(courses)
    } catch (err) {
      toast(t('instrCourses.updateFailed'), errorMessage(err), 'error')
    } finally {
      setSaving(false)
    }
  }

  const load = useCallback(() => {
    const token = getStoredToken()
    if (!token) return
    setStatus('loading')
    studentApi.listMyCourses(token)
      .then((r) => { setMyCourses(r?.courses ?? []); setStatus('ready') })
      .catch(() => setStatus('error'))
  }, [])
  useEffect(load, [load])

  const safeCourses = myCourses ?? []
  const list = safeCourses.filter((c) => tab === 'all' || c.status === tab)
  const tabs = [
    { id: 'all', label: t('learn.allTab', { count: safeCourses.length }) },
    { id: 'draft', label: `${t('admin.status_draft')} (${safeCourses.filter((c) => c.status === 'draft').length})` },
    { id: 'pending', label: `${t('admin.status_pending')} (${safeCourses.filter((c) => c.status === 'pending').length})` },
    { id: 'published', label: `${t('admin.status_published')} (${safeCourses.filter((c) => c.status === 'published').length})` }
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">{t('instrCourses.myCourses')}</h1>
          <p className="mt-1 text-sm text-muted">{t('instrCourses.myCoursesDesc')}</p>
        </div>
        <Button variant="primary" onClick={() => nav('/instructor/courses/new')}><Plus className="h-4 w-4" /> {t('instrCourses.newCourse')}</Button>
      </div>

      <Tabs tabs={tabs} active={tab} onChange={setTab} />

      {status === 'loading' ? <Loading /> : status === 'error' ? <LoadError onRetry={load} /> : list.length === 0 ? (
        <div className="card p-12 text-center">
          <p className="font-display text-lg font-semibold text-ink">{t('instrCourses.emptyTitle')}</p>
          <p className="mt-1 text-sm text-muted">{t('instrCourses.emptyMessage')}</p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {list.map((c) => (
            <div key={c.id} className="card flex min-w-0 gap-4 p-4">
              {c.thumbnail
                ? <img src={c.thumbnail} alt="" className="h-16 w-24 shrink-0 rounded-card object-cover sm:h-24 sm:w-36" />
                : <span className="h-16 w-24 shrink-0 rounded-card bg-brand-900 sm:h-24 sm:w-36" />}
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="line-clamp-1 font-semibold text-ink">{c.title}</h3>
                    <p className="mt-0.5 text-xs text-muted">{t('instrCourses.studentsRating', { students: c.studentCount.toLocaleString(), rating: c.rating.toFixed(1) })}</p>
                  </div>
                  <Badge color={c.status === 'published' ? 'success' : c.status === 'pending' ? 'warning' : c.status === 'draft' ? 'line' : 'ink'}>{t(`admin.status_${c.status}`)}</Badge>
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
                  <Button variant="outline" className="flex-1 py-1.5 text-xs" onClick={() => nav(`/instructor/courses/${c.id}/edit`)}>{t('instrCourses.editCourse')}</Button>
                  {/* Only admins can take a live course down. */}
                  {(c.status !== 'published' || currentUser?.role === 'admin') && <Button variant="outline" className="flex-1 py-1.5 text-xs" disabled={saving} onClick={() => changeStatus(c)}>
                    {c.status === 'published' ? t('instrCourses.unpublish') : c.status === 'pending' ? t('instrCourses.withdraw') : t('instrCourses.submitForReview')}
                  </Button>}
                </div>
                {c.status === 'published' && currentUser?.role !== 'admin' && (
                  <p className="mt-2 text-xs text-muted">{t('instrCourses.liveAdminOnly')} <Link to="/support" className="font-medium text-brand-700 hover:underline">{t('mktg.contactSupport')}</Link></p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
