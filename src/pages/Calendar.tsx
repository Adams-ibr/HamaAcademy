import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { LoadError } from '../components/ui'
import { cn } from '../lib/utils'
import { Link } from 'react-router'
import { type Assignment, useLearning } from '../lib/api/learning'

export default function Calendar() {
  const { t, i18n } = useTranslation()
  const [month, setMonth] = useState(() => new Date())
  const year = month.getFullYear()
  const m = month.getMonth()
  const daysInMonth = new Date(year, m + 1, 0).getDate()
  const firstDay = new Date(year, m, 1).getDay()
  const today = new Date()
  const { data, error, request } = useLearning<Assignment[]>('me/assignments')
  const upcoming = (data ?? []).filter(a => a.deadline && a.status === 'open' && !a.submissions.length)
    .map(a => ({ ...a, date: new Date(a.deadline!) }))
  const deadlines = upcoming.filter(a => a.date.getMonth() === m && a.date.getFullYear() === year)
  const monthName = month.toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' })
  const dayNames = Array.from({ length: 7 }).map((_, i) => new Date(2024, 0, i + 7).toLocaleDateString(i18n.language, { weekday: 'short' }))

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">{t('cal.title')}</h1>
          <p className="mt-1 text-sm text-muted">{t('cal.subtitle')}</p>
        </div>
        <div className="flex items-center justify-between gap-1 sm:justify-start">
          <button type="button" onClick={() => setMonth(new Date(year, m - 1, 1))} className="rounded p-3 text-muted hover:bg-line/40 hover:text-ink" aria-label={t('cal.prevMonth')}><ChevronLeft className="h-5 w-5" /></button>
          <span aria-live="polite" className="text-center text-sm font-semibold text-ink sm:w-36">{monthName}</span>
          <button type="button" onClick={() => setMonth(new Date(year, m + 1, 1))} className="rounded p-3 text-muted hover:bg-line/40 hover:text-ink" aria-label={t('cal.nextMonth')}><ChevronRight className="h-5 w-5" /></button>
        </div>
      </div>

      <div className="card p-4">
        <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold uppercase text-muted">
          {dayNames.map((d, i) => <div key={i} className="min-w-0 break-words py-2">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: firstDay }).map((_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1
            const isToday = today.getFullYear() === year && today.getMonth() === m && today.getDate() === day
            const items = deadlines.filter((d) => d.date.getDate() === day)
            return (
              <div key={day} className={cn('min-h-16 min-w-0 rounded-card border p-1 sm:min-h-20 sm:p-1.5', isToday ? 'border-brand-500 bg-brand-50' : 'border-line bg-surface')} aria-current={isToday ? 'date' : undefined}>
                <span className={cn('text-xs font-medium', isToday ? 'text-brand-700' : 'text-muted')}>{day}</span>
                {items.map(it => (
                  <Link to={`/assignments#${it.id}`} key={it.id} className="mt-1 block truncate rounded bg-brand-500/10 px-1 py-0.5 text-[10px] font-medium text-brand-700">{it.title}</Link>
                ))}
              </div>
            )
          })}
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-lg font-semibold text-ink">{t('cal.upcomingDeadlines')}</h2>
        {error && !data && <LoadError message={error} onRetry={() => void request()} />}
        {data && !upcoming.some(a => a.date >= today) && <div className="card p-8 text-center text-sm text-muted">{t('cal.noDeadlines')}</div>}
        {upcoming.filter(a => a.date >= today).map(a => <Link key={a.id} to={`/assignments#${a.id}`} className="card mb-2 block p-4">{a.title} · {a.course} · {a.date.toLocaleString()}</Link>)}
      </div>
    </div>
  )
}
