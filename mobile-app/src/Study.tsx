import React, { useEffect, useRef, useState } from 'react'
import { Share, Text, View } from 'react-native'
import { Client, Course, Enrollment, origin } from './api'
import { CourseLine } from './Catalogue'
import type { Go } from './navigation'
import { Button, Empty, Field, openExternal, s, Status, useLeaveGuard, useResource } from './ui'

export function Library({ api, go }: { api: Client; go: Go }) {
  const mine = useResource<{ enrollments: Enrollment[] }>(api, 'me/enrollments')
  return <>
    <Text accessibilityRole="header" style={s.hero}>My learning</Text>
    <Status resource={mine} />
    {mine.data?.enrollments.length === 0 && <Empty title="No courses yet" text="Courses you enroll in are kept here.">
      <Button label="Find a course" onPress={() => go('Courses')} /></Empty>}
    {mine.data?.enrollments.map(e => <View key={e.courseId} style={s.card}>
      <CourseLine course={e.course ?? {}} note={`${e.progress}% complete`} onPress={() => go({ name: 'Contents', id: e.courseId })} />
      <Button label={e.progress ? 'Continue learning' : 'Start course'} onPress={() => go({ name: 'Contents', id: e.courseId })} />
    </View>)}
    {(['Assignments', 'Assessments', 'Community', 'Certificates'] as const).map(label =>
      <Button key={label} secondary label={label} onPress={() => go(label)} />)}
  </>
}

export function Certificates({ api, student }: { api: Client; student: string }) {
  type Certificate = { id: string; verificationCode: string; course?: Course; completionDate: string }
  const resource = useResource<{ certificates: Certificate[] }>(api, 'me/certificates')
  return <>
    <Text accessibilityRole="header" style={s.hero}>Certificates</Text><Status resource={resource} />
    {resource.data?.certificates.length === 0 && <Empty title="No certificates yet" text="Finish the lessons and pass every assessment in a course to earn its certificate." />}
    {resource.data?.certificates.map(c => {
      const link = `${origin}/verify-certificate/${encodeURIComponent(c.verificationCode)}`
      const title = c.course?.title ?? 'Hama Academy course'
      return <View key={c.id} style={s.card}>
        <Text style={s.muted}>Certificate of completion</Text>
        <Text style={s.title}>{title}</Text>
        <Text style={s.text}>Awarded to {student}</Text>
        <Text style={s.text}>Completed {new Date(c.completionDate).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</Text>
        <Text selectable style={s.muted}>{c.verificationCode}</Text>
        <Text selectable style={s.muted}>{link}</Text>
        <Button label="Share certificate" onPress={() => { Share.share({ message: `${title} certificate from Hama Academy: ${link}` }).catch(() => {}) }} />
        <Button secondary label="Open public certificate page" onPress={() => openExternal(link)} />
      </View>
    })}
  </>
}

type Assessment = {
  id: string; title: string; courseTitle: string; timeLimit: number; passingScore: number
  attemptCount: number; retakeLimit: number; bestScore: number | null; passed: boolean
}
type Question = { id: string; type: string; question: string; options: string[] }
type Result = { score: number; passed: boolean; correct: number; total: number }

export function Assessments({ api, go }: { api: Client; go: Go }) {
  const list = useResource<{ assessments: Assessment[] }>(api, 'me/assessments')
  return <>
    <Text style={s.hero}>Assessments</Text><Status resource={list} />
    {list.data?.assessments.length === 0 && <Empty title="No assessments yet" text="Quizzes and exams from your courses appear here." />}
    {list.data?.assessments.map(a => <View key={a.id} style={s.card}>
      <Text style={s.muted}>{a.courseTitle}</Text><Text style={s.title}>{a.title}</Text>
      <Text style={s.text}>{a.timeLimit} min · Pass at {a.passingScore}% · Attempts {a.attemptCount}/{a.retakeLimit}</Text>
      {a.bestScore != null && <Text style={s.text}>Best score: {a.bestScore}%</Text>}
      <Button label={a.passed ? 'Passed' : 'Start assessment'} disabled={a.passed || a.attemptCount >= a.retakeLimit} onPress={() => go({ name: 'Quiz', id: a.id })} />
    </View>)}
  </>
}

export function Attempt({ api, id, exit }: { api: Client; id: string; exit: () => void }) {
  const path = `me/assessments/${id}`
  const questions = useResource<{ assessment: { title: string; timeLimit: number; questions: Question[] } }>(api, path)
  const item = questions.data?.assessment
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({})
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [remaining, setRemaining] = useState<number>()
  const submitted = useRef(false)
  const submit = async () => {
    if (submitted.current) return
    submitted.current = true
    setBusy(true)
    setError('')
    try { setResult((await api<{ result: Result }>(`${path}/attempt`, { answers })).result) }
    catch (e) { setError((e as Error).message); submitted.current = false }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (!item?.timeLimit || result) return
    const deadline = Date.now() + item.timeLimit * 60000
    const tick = () => setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [item?.timeLimit, result])
  useEffect(() => {
    if (remaining === 0 && !error && !result) void submit()
  }, [remaining, error, result])
  const answered = Object.values(answers).some(value => value.length)
  useLeaveGuard(answered && !result && {
    title: 'Leave this assessment?', message: 'Your answers have not been submitted and will be lost.', leave: 'Leave', stay: 'Keep working'
  })
  if (result) return <>
    <Text style={s.hero}>{result.passed ? 'Passed' : 'Not passed'} · {result.score}%</Text>
    <Text style={s.text}>{result.correct} of {result.total} correct</Text>
    <Button label="Back to assessments" onPress={exit} />
  </>
  const locked = busy || remaining === 0
  return <>
    {!!item && <Text style={s.title}>{item.title}{remaining === undefined ? '' : ` · ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`}</Text>}
    <Status resource={questions} />
    {item?.questions.map(q => {
      const answer = answers[q.id]
      const set = (value: string | string[]) => setAnswers(prev => ({ ...prev, [q.id]: value }))
      return <View key={q.id} style={s.card}>
        <Text style={s.title}>{q.question}</Text>
        {['mc','multi','truefalse'].includes(q.type) ? q.options.map((label, i) => {
          const index = String(i)
          const values = Array.isArray(answer) ? answer : []
          const checked = answer === index || values.includes(index)
          return <Button key={i} label={label} secondary={!checked} disabled={locked} onPress={() =>
            set(q.type !== 'multi' ? index : checked ? values.filter(v => v !== index) : [...values, index])} />
        }) : <Field editable={!locked} label="Your answer" placeholder="Type your answer" multiline value={String(answer ?? '')} onChangeText={set} />}
      </View>
    })}
    {!!error && <Text style={s.error}>{error}</Text>}
    {!!item && <Button label="Submit answers" disabled={busy} onPress={submit} />}
    <Button label="Leave assessment" secondary disabled={busy} onPress={exit} />
  </>
}
