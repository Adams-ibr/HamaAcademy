import { useTranslation } from 'react-i18next'
import { Award } from 'lucide-react'
import { useApp } from '../lib/store'
import { Avatar, Badge, LoadError } from '../components/ui'
import { formatDate } from '../lib/utils'

export default function ProfilePage() {
  const { currentUser, enrollments, certificates, studentData, reloadStudentData } = useApp()
  const { t } = useTranslation()
  const user = currentUser!
  const myCerts = certificates.filter((c) => c.userId === user.id)
  const completed = enrollments.filter((e) => e.userId === user.id && e.status === 'completed')
  const mine = enrollments.filter(e => e.userId === user.id)
  const learnedHours = Math.round(mine.reduce((sum,e) => sum + (e.course?.duration ?? 0) * e.progress / 6000, 0))
  const failed = studentData.enrollments === 'error' || studentData.certificates === 'error'

  return (
    <div className="space-y-6">
      <div className="card flex flex-col items-center gap-4 p-8 sm:flex-row sm:items-start">
        <Avatar name={user.name} size="xl" />
        <div className="flex-1 text-center sm:text-left">
          <h1 className="font-display text-2xl font-bold text-ink">{user.name}</h1>
          <p className="text-sm text-muted">{user.title || t(user.role === 'instructor' ? 'instrDash.instructor' : 'profile.learner')} · {t('profile.joined', { date: formatDate(user.joinedAt) })}</p>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">{user.bio?.trim() || t('profile.bioFallback')}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">
            {(user.skills ?? []).map((s) => <Badge key={s} color="brand">{s}</Badge>)}
            {studentData.certificates === 'ready' && myCerts.length === 0 && <Badge color="line">{t('profile.newLearner')}</Badge>}
          </div>
        </div>
        {!failed && <div className="flex gap-6 text-center">
          <div><p className="text-2xl font-bold text-ink">{completed.length}</p><p className="text-xs text-muted">{t('profile.courses')}</p></div>
          <div><p className="text-2xl font-bold text-ink">{myCerts.length}</p><p className="text-xs text-muted">{t('profile.certificates')}</p></div>
          <div><p className="text-2xl font-bold text-ink">{learnedHours}h</p><p className="text-xs text-muted">{t('profile.learned')}</p></div>
        </div>}
      </div>

      {failed ? <LoadError onRetry={reloadStudentData} /> : <div className="card space-y-3 p-5">
        <h2 className="font-semibold">{t('profile.learningActivity')}</h2>
        {mine.map(e => <div className="flex justify-between" key={e.id}>
          <span>{e.course?.title}</span><span>{e.progress}%</span>
        </div>)}
      </div>}
    </div>
  )
}