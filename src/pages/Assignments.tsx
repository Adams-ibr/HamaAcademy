import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { Button, FormError, LoadError, Loading } from '../components/ui'
import { getStoredToken, studentApi, type AdminCourse } from '../lib/api/auth'
import { useLearning, type Assignment } from '../lib/api/learning'

export default function Assignments({ teaching = false }: { teaching?: boolean }) {
  const { t } = useTranslation()
  const { data, error, saving, request } = useLearning<Assignment[]>(teaching ? 'me/teaching/assignments' : 'me/assignments')
  const [courses, setCourses] = useState<AdminCourse[]>([])
  const [courseError, setCourseError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const { hash } = useLocation()
  useEffect(() => {
    if (hash && data) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [data, hash])
  useEffect(() => {
    const token = getStoredToken()
    if (!teaching || !token) return
    setCourseError(false)
    studentApi.listMyCourses(token).then(r => setCourses(r.courses)).catch(() => setCourseError(true))
  }, [teaching, attempt])

  const submit = (action: string, ids: Record<string,string> = {}) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const values = Object.fromEntries(new FormData(form))
    const deadline = values.deadline ? new Date(String(values.deadline)).toISOString() : null
    if (await request({ ...values, ...ids, action, deadline })) form.reset()
  }
  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-bold text-ink">{t('asgn.title')}</h1>
      {courseError && <LoadError onRetry={() => setAttempt(n => n + 1)} />}
      {teaching && !courseError && <form className="card grid gap-3 p-5 sm:grid-cols-2" onSubmit={submit('create')}>
        <select className="input-base" name="courseId" required aria-label={t('common.course')}>
          <option value="">{t('asgn.selectCourse')}</option>
          {courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <input className="input-base" name="title" aria-label={t('asgn.titlePlaceholder')} placeholder={t('asgn.titlePlaceholder')} required />
        <textarea className="input-base sm:col-span-2" name="description" aria-label={t('asgn.instructions')} placeholder={t('asgn.instructions')} required />
        <label>{t('asgn.dueLabel')}<input type="datetime-local" name="deadline" className="input-base" /></label>
        <label>{t('asgn.pointsLabel')}<input type="number" name="points" min={1} max={10000} defaultValue={100} required className="input-base" /></label>
        <Button variant="primary" type="submit" disabled={saving || !courses.length}>{t('asgn.create')}</Button>
      </form>}
      {error && (data ? <FormError>{error}</FormError> : <LoadError message={error} onRetry={() => void request()} />)}
      {!data && !error && <Loading />}
      {data?.length === 0 && <p className="card p-6 text-muted">{t('asgn.emptyTitle')}</p>}
      {data?.map(a => {
        const closed = a.status !== 'open' || (a.deadline && Date.parse(a.deadline) <= Date.now())
        return <article id={a.id} key={a.id} className="card space-y-3 p-5">
          <p className="text-sm text-muted">{a.course} · {t('asgn.points', { count: a.points })} · {a.deadline ? new Date(a.deadline).toLocaleString() : t('asgn.noDeadline')}</p>
          <h2 className="text-lg font-semibold">{a.title}</h2>
          <p className="whitespace-pre-wrap">{a.description}</p>
          {a.submissions.map(s => <section key={s.id} className="space-y-2 rounded-card bg-paper p-4">
            <p className="text-sm text-muted">{s.name} · {new Date(s.submittedAt).toLocaleString()}</p>
            <p className="whitespace-pre-wrap break-words">{s.text}</p>
            {s.link && /^https?:\/\//i.test(s.link) && <a className="underline" href={s.link} target="_blank" rel="noopener noreferrer">{t('asgn.openSubmission')}</a>}
            <p className="font-semibold">{s.grade == null ? t('asgn.awaitingGrade') : `${s.grade}/${a.points} · ${s.feedback ?? ''}`}</p>
            {teaching && <form key={`${s.grade}:${s.feedback}`} className="flex flex-wrap gap-2" onSubmit={submit('grade', { submissionId: s.id })}>
              <input className="input-base max-w-28" type="number" placeholder={t('asgn.gradeLabel')} aria-label={t('asgn.gradeLabel')} name="grade" defaultValue={s.grade ?? ''} min={0} max={a.points} required />
              <input className="input-base flex-1" name="feedback" defaultValue={s.feedback ?? ''} placeholder={t('asgn.feedbackLabel')} aria-label={t('asgn.feedbackLabel')} />
              <Button variant="primary" type="submit" disabled={saving}>{t('asgn.saveGrade')}</Button>
            </form>}
          </section>)}
          {!a.submissions.length && (teaching ? <p>{t('asgn.noSubmissions')}</p> : closed ? <p>{t('asgn.closed')}</p> :
            <form className="space-y-3" onSubmit={submit('submit', { assignmentId: a.id })}>
              <textarea className="input-base" name="text" aria-label={t('asgn.answerPlaceholder')} placeholder={t('asgn.answerPlaceholder')} />
              <input className="input-base" type="url" name="link" aria-label={t('asgn.linkPlaceholder')} placeholder={t('asgn.linkPlaceholder')} />
              <Button variant="primary" type="submit" disabled={saving}>{t('asgn.submit')}</Button>
            </form>)}
        </article>
      })}
    </div>
  )
}
