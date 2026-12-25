import React, { useState } from 'react'
import { Text, View } from 'react-native'
import { Client, Course, money } from './api'
import { Button, Empty, Field, s, Status, useResource } from './ui'

export function Updates({ api }: { api: Client }) {
  type Notice = { id: string; title: string; message: string; read: boolean }
  type Announcement = { id: string; title: string; body: string; authorName: string }
  const notices = useResource<{ notifications: Notice[] }>(api, 'me/notifications')
  const posts = useResource<{ announcements: Announcement[] }>(api, 'me/announcements')
  const [error, setError] = useState('')
  return <>
    <Text style={s.hero}>Notifications</Text>
    <Status resource={notices} />
    {!!error && <Text style={s.error}>{error}</Text>}
    {notices.data?.notifications.some(n => !n.read) && <Button label="Mark all read" onPress={async () => {
      try { await api('me/notifications/read', {}); setError(''); await notices.load() }
      catch (e) { setError((e as Error).message) }
    }} />}
    {notices.data?.notifications.length === 0 && <Empty title="No notifications" />}
    {notices.data?.notifications.map(n => <View style={s.card} key={n.id}>
      <Text style={s.title}>{!n.read && '● '}{n.title}</Text><Text style={s.text}>{n.message}</Text>
    </View>)}
    <Text style={s.title}>Announcements</Text>
    <Status resource={posts} />
    {posts.data?.announcements.length === 0 && <Empty title="No announcements" />}
    {posts.data?.announcements.map(a => <View key={a.id} style={s.card}>
      <Text style={s.title}>{a.title}</Text><Text style={s.muted}>{a.authorName}</Text>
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
    <Text style={s.hero}>Teaching</Text>
    <View style={s.row}>{(['Roster', 'Earnings', 'Coursework'] as const).map(label =>
      <Button key={label} label={label} secondary={label !== section} onPress={() => select(label)} />)}</View>
    {section === 'Coursework' ? <Coursework api={api} /> : <>
      <Status resource={report} />
      {report.data && (section === 'Roster' ? <>
        <Field label="Search students and courses" placeholder="Name or course title" value={query} onChangeText={setQuery} />
        <Text style={s.text}>{report.data.students.length} enrollments</Text>
        {report.data.students.filter(r => `${r.name} ${r.title}`.toLowerCase().includes(query.toLowerCase())).map(r =>
          <View key={r.id} style={s.card}><Text style={s.title}>{r.name}</Text><Text style={s.text}>{r.title} · {r.progress}%</Text></View>)}
      </> : <>
        <Text style={s.title}>Total: ₦{report.data.sales.reduce((sum, row) => sum + row.earnings, 0).toLocaleString('en-NG')}</Text>
        {report.data.sales.map(row => <View key={`${row.month}-${row.courseId}-${row.title}`} style={s.card}>
          <Text style={s.title}>{row.title}</Text><Text style={s.text}>{row.month} · {money(row.earnings)}</Text>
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
  const due = deadline ? new Date(deadline) : null
  return <>
    <Status resource={courses} />
    <View style={s.card}>
      <Text style={s.title}>Create assignment</Text>
      {courses.data?.courses.map(c => <Button key={c.id} label={c.title} secondary={courseId !== c.id} onPress={() => select(c.id)} />)}
      <Field label="Title" placeholder="Week 1 exercise" value={title} onChangeText={setTitle} />
      <Field multiline label="Instructions" placeholder="What should students do?" value={description} onChangeText={setDescription} />
      <Field keyboardType="numeric" label="Points" placeholder="100" hint="From 1 to 10,000." value={points} onChangeText={setPoints} />
      <Field label="Due date (optional)" placeholder="2027-01-31T17:00" hint="Year-month-day, then T and the time." autoCapitalize="characters"
        error={due && isNaN(due.getTime()) ? 'Use the form 2027-01-31T17:00.' : ''} value={deadline} onChangeText={setDeadline} />
      {due && !isNaN(due.getTime()) && <Text style={s.muted}>{due.toLocaleString()}</Text>}
      <Button label="Create" disabled={!courseId || !title.trim() || !points || assignments.busy || (!!due && isNaN(due.getTime()))}
        onPress={async () => {
          if (await assignments.load({ action: 'create', courseId, title, description, points, deadline: due?.toISOString() })) {
            setTitle(''); setDescription(''); setDeadline('')
          }
        }} />
    </View>
    <Status resource={assignments} />
    {assignments.data?.map(a => <View style={s.card} key={a.id}>
      <Text style={s.muted}>{a.course}</Text><Text style={s.title}>{a.title} · {a.points} points</Text>
      {!a.submissions.length && <Text style={s.text}>No submissions yet.</Text>}
      {a.submissions.map(sub => <Grade key={sub.id} item={sub} busy={assignments.busy} save={assignments.load} />)}
    </View>)}
  </>
}

function Grade({ item, busy, save }: { item: Submission; busy: boolean; save: (body: object) => Promise<boolean> }) {
  const [grade, setGrade] = useState(String(item.grade ?? ''))
  const [feedback, setFeedback] = useState(item.feedback ?? '')
  return <View style={s.card}>
    <Text style={s.title}>{item.name} · {item.grade ?? 'Ungraded'}</Text>
    <Text selectable style={s.text}>{item.text} {item.link}</Text>
    <Field label="Grade" placeholder="0" keyboardType="numeric" value={grade} onChangeText={setGrade} />
    <Field label="Feedback" placeholder="What went well, what to improve" value={feedback} onChangeText={setFeedback} />
    <Button disabled={busy || !grade} label="Save grade" onPress={() => save({ action: 'grade', submissionId: item.id, grade, feedback })} />
  </View>
}
