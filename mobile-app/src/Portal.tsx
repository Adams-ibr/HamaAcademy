import React, { useContext, useEffect, useState } from 'react'
import { AppState, Text, View } from 'react-native'
import { Client, Course, naira } from './api'
import { date, dateTime, t } from './i18n'
import { Active, Button, Empty, Failed, Field, s, Status, useResource } from './ui'

export function Updates({ api }: { api: Client }) {
  type Notice = { id: string; title: string; message: string; read: boolean }
  type Announcement = { id: string; title: string; body: string; authorName: string; createdAt: string }
  const notices = useResource<{ notifications: Notice[] }>(api, 'me/notifications')
  const posts = useResource<{ announcements: Announcement[] }>(api, 'me/announcements')
  const active = useContext(Active)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!active) return
    const refresh = () => { void notices.refresh(); void posts.refresh() }
    const timer = setInterval(refresh, 60000)
    const state = AppState.addEventListener('change', next => { if (next === 'active') refresh() })
    return () => { clearInterval(timer); state.remove() }
  }, [active, notices.refresh, posts.refresh])
  return <>
    <Text accessibilityRole="header" style={s.hero}>{t('page.Updates')}</Text>
    <Status resource={notices} />
    <Failed error={error} />
    {notices.data?.notifications.some(n => !n.read) && <Button label={t('notice.markRead')} onPress={async () => {
      try { await api('me/notifications/read', {}); setError(''); await notices.load() }
      catch (e) { setError((e as Error).message) }
    }} />}
    {notices.data?.notifications.length === 0 && <Empty title={t('notice.empty')} />}
    {notices.data?.notifications.map(n => <View style={s.card} key={n.id}>
      <Text style={s.title}>{!n.read && '● '}{n.title}</Text><Text style={s.text}>{n.message}</Text>
    </View>)}
    <Text accessibilityRole="header" style={s.title}>{t('notice.announcements')}</Text>
    <Status resource={posts} />
    {posts.data?.announcements.length === 0 && <Empty title={t('notice.noAnnouncements')} />}
    {posts.data?.announcements.map(a => <View key={a.id} style={s.card}>
      <Text style={s.title}>{a.title}</Text><Text style={s.muted}>{[a.authorName, date(a.createdAt)].filter(Boolean).join(' · ')}</Text>
      <Text style={s.text}>{a.body}</Text>
    </View>)}
  </>
}

type Report = {
  students: { id: string; name: string; title: string; progress: number }[]
  sales: { month: string; title: string; earnings: number; courseId: string }[]
}
type Submission = { id: string; name: string; text: string; link?: string; grade: number | null; feedback?: string }
type Work = { id: string; course: string; title: string; points: number; submissions: Submission[] }

export function Teaching({ api }: { api: Client }) {
  const [section, select] = useState<'Roster' | 'Earnings' | 'Coursework'>('Roster')
  const report = useResource<Report>(api, 'me/teaching/report')
  const [query, setQuery] = useState('')
  return <>
    <Text accessibilityRole="header" style={s.hero}>{t('teach.title')}</Text>
    <View style={[s.row, { flexWrap: 'wrap' }]}>{(['Roster', 'Earnings', 'Coursework'] as const).map(label =>
      <Button key={label} label={t(`teach.${label}`)} selected={label === section} secondary={label !== section} onPress={() => select(label)} />)}</View>
    {section === 'Coursework' ? <Coursework api={api} /> : <>
      <Status resource={report} />
      {report.data && (section === 'Roster' ? <>
        <Field label={t('teach.search')} placeholder={t('teach.searchPlaceholder')} value={query} onChangeText={setQuery} />
        <Text style={s.text}>{t('teach.enrollments', { count: report.data.students.length })}</Text>
        {report.data.students.filter(r => `${r.name} ${r.title}`.toLowerCase().includes(query.toLowerCase())).map(r =>
          <View key={r.id} style={s.card}><Text style={s.title}>{r.name}</Text><Text style={s.text}>{r.title} · {r.progress}%</Text></View>)}
      </> : <>
        <Text style={s.title}>{t('teach.total', { amount: `₦${report.data.sales.reduce((sum, row) => sum + row.earnings, 0).toLocaleString('en-NG')}` })}</Text>
        {report.data.sales.map(row => <View key={`${row.month}-${row.courseId}-${row.title}`} style={s.card}>
          <Text style={s.title}>{row.title}</Text><Text style={s.text}>{row.month} · {naira(row.earnings)}</Text>
        </View>)}
      </>)}
    </>}
  </>
}

function Coursework({ api }: { api: Client }) {
  const courses = useResource<{ courses: Course[] }>(api, 'me/courses')
  const assignments = useResource<Work[]>(api, 'me/teaching/assignments')
  const [courseId, select] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [points, setPoints] = useState('100')
  const [deadline, setDeadline] = useState('')
  const [error, setError] = useState('')
  const due = deadline ? new Date(deadline) : null
  return <>
    <Status resource={courses} />
    <View style={s.card}>
      <Text style={s.title}>{t('teach.createTitle')}</Text>
      {courses.data?.courses.map(c => <Button key={c.id} label={c.title} selected={courseId === c.id} secondary={courseId !== c.id} onPress={() => select(c.id)} />)}
      <Field label={t('teach.name')} placeholder={t('teach.namePlaceholder')} value={title} onChangeText={setTitle} />
      <Field multiline label={t('teach.instructions')} placeholder={t('teach.instructionsPlaceholder')} value={description} onChangeText={setDescription} />
      <Field keyboardType="numeric" label={t('teach.points')} placeholder="100" hint={t('teach.pointsHint')} value={points} onChangeText={setPoints} />
      <Field label={t('teach.due')} placeholder="2027-01-31T17:00" hint={t('teach.dueHint')} autoCapitalize="characters"
        error={due && isNaN(due.getTime()) ? t('teach.dueInvalid') : ''} value={deadline} onChangeText={setDeadline} />
      {due && !isNaN(due.getTime()) && <Text style={s.muted}>{dateTime(due)}</Text>}
      <Failed error={error} />
      <Button label={t('teach.create')} disabled={!courseId || !title.trim() || !points || assignments.busy || (!!due && isNaN(due.getTime()))}
        onPress={async () => {
          setError('')
          if (await assignments.load({ action: 'create', courseId, title, description, points, deadline: due?.toISOString() }, setError)) {
            setTitle(''); setDescription(''); setDeadline('')
          }
        }} />
    </View>
    <Status resource={assignments} />
    {assignments.data?.map(a => <View style={s.card} key={a.id}>
      <Text style={s.muted}>{a.course}</Text><Text style={s.title}>{a.title} · {t('teach.pointsCount', { count: a.points })}</Text>
      {!a.submissions.length && <Text style={s.text}>{t('teach.noSubmissions')}</Text>}
      {a.submissions.map(sub => <Grade key={sub.id} item={sub} busy={assignments.busy} save={assignments.load} />)}
    </View>)}
  </>
}

function Grade({ item, busy, save }: { item: Submission; busy: boolean
  save: (body: object, fail: (message: string) => void) => Promise<boolean> }) {
  const [grade, setGrade] = useState(String(item.grade ?? ''))
  const [feedback, setFeedback] = useState(item.feedback ?? '')
  const [error, setError] = useState('')
  return <View style={s.card}>
    <Text style={s.title}>{item.name} · {item.grade ?? t('teach.ungraded')}</Text>
    <Text selectable style={s.text}>{[item.text, item.link].filter(Boolean).join(' ')}</Text>
    <Field label={t('teach.grade')} placeholder="0" keyboardType="numeric" value={grade} onChangeText={setGrade} />
    <Field label={t('teach.feedback')} placeholder={t('teach.feedbackPlaceholder')} value={feedback} onChangeText={setFeedback} />
    <Failed error={error} />
    <Button disabled={busy || !grade} label={t('teach.saveGrade')} onPress={() => {
      setError('')
      void save({ action: 'grade', submissionId: item.id, grade, feedback }, setError)
    }} />
  </View>
}
