import React, { useEffect, useRef, useState } from 'react'
import { Alert, Linking, Text, View } from 'react-native'
import { useVideoPlayer, VideoView } from 'expo-video'
import { Client, Course, Enrollment, Lesson, origin } from './api'
import { Button, Field, s, Status, useResource } from './ui'

type StudyProps = { api: Client; go: (screen: 'Assignments' | 'Assessments' | 'Community' | 'Certificates' | 'Courses') => void }

function open(url: string) {
  Linking.openURL(url).catch(() => Alert.alert('Could not open this link.'))
}

export function Library({ api, go }: StudyProps) {
  const mine = useResource<{ enrollments: Enrollment[] }>(api, 'me/enrollments')
  const [course, select] = useState<Enrollment>()
  if (course) return <>
    <Button label="Back to my courses" secondary onPress={() => { select(undefined); void mine.load() }} />
    <Reader api={api} enrollment={course} go={go} />
  </>
  return <>
    <Text style={s.hero}>My learning</Text>
    <Status resource={mine} />
    {mine.data?.enrollments.length === 0 && <Button label="Find a course" onPress={() => go('Courses')} />}
    {mine.data?.enrollments.map(e => <View key={e.courseId} style={s.card}>
      <Text style={s.title}>{e.course?.title}</Text>
      <Text style={s.text}>{e.progress}% complete</Text>
      <Button label={e.progress ? 'Continue learning' : 'Start course'} onPress={() => select(e)} />
    </View>)}
    {(['Assignments', 'Assessments', 'Community', 'Certificates'] as const).map(label =>
      <Button key={label} secondary label={label} onPress={() => go(label)} />)}
  </>
}

function Media({ url }: { url: string }) {
  const player = useVideoPlayer(url)
  return <VideoView player={player} nativeControls allowsFullscreen style={{ width: '100%', aspectRatio: 16 / 9 }} />
}

function Reader({ api, enrollment, go }: StudyProps & { enrollment: Enrollment }) {
  type Full = Course & { sections: { id: string; title: string; lessons: Lesson[] }[] }
  const resource = useResource<{ course: Full }>(api, `courses/${enrollment.courseId}/full`)
  const [progress, update] = useState(enrollment)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lessons = resource.data?.course.sections.flatMap(section => section.lessons) ?? []
  const current = lessons.find(l => l.id === progress.currentLessonId) ?? lessons[0]
  const done = progress.completedLessons ?? []
  const save = async (lesson: Lesson, complete = false) => {
    setBusy(true)
    setError('')
    try {
      const result = await api<{ enrollment: Enrollment }>(`me/enrollments/${enrollment.courseId}`, {
        currentLessonId: lesson.id, completedLessons: complete ? [lesson.id] : []
      }, 'PATCH')
      update(result.enrollment)
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  return <>
    <Text style={s.hero}>{enrollment.course?.title}</Text>
    <Status resource={resource} />
    {resource.data && !current && <Text style={s.text}>No lessons available yet.</Text>}
    {current && <View style={s.card}>
      <Text style={s.muted}>{progress.progress}% complete · {current.type}</Text>
      <Text style={s.title}>{current.title}</Text>
      {current.videoUrl?.startsWith('https://') && <>
        {!/youtu\.be|youtube\.com|vimeo\.com/.test(current.videoUrl) && <Media key={current.videoUrl} url={current.videoUrl} />}
        <Button label="Open media externally" secondary onPress={() => open(current.videoUrl!)} />
      </>}
      {!!current.content && <Text selectable style={s.text}>{current.content.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')}</Text>}
      {current.resourceUrl?.startsWith('https://') && <Button secondary label="Open resource" onPress={() => open(current.resourceUrl!)} />}
      {!!error && <Text style={s.error}>{error}</Text>}
      <Button disabled={busy || done.includes(current.id)} label={done.includes(current.id) ? 'Completed' : 'Mark complete'} onPress={() => save(current, true)} />
      {lessons.indexOf(current) < lessons.length - 1 && <Button secondary label="Next lesson" disabled={busy}
        onPress={() => save(lessons[lessons.indexOf(current) + 1])} />}
    </View>}
    {resource.data?.course.sections.map(section => <View key={section.id} style={s.card}>
      <Text style={s.title}>{section.title}</Text>
      {section.lessons.map(l => <Button key={l.id} disabled={busy} secondary={current?.id !== l.id}
        label={`${done.includes(l.id) ? '✓ ' : ''}${l.title}`} onPress={() => save(l)} />)}
    </View>)}
    <Button label="Assignments" secondary onPress={() => go('Assignments')} />
    <Button label="Assessments" secondary onPress={() => go('Assessments')} />
    <Button label="Course discussions" secondary onPress={() => go('Community')} />
  </>
}

export function Certificates({ api }: { api: Client }) {
  type Certificate = { id: string; verificationCode: string; course?: Course; completionDate: string }
  const resource = useResource<{ certificates: Certificate[] }>(api, 'me/certificates')
  return <>
    <Text style={s.hero}>Certificates</Text><Status resource={resource} />
    {resource.data?.certificates.length === 0 && <Text style={s.text}>Finish lessons and pass all required assessments to earn a certificate.</Text>}
    {resource.data?.certificates.map(c => <View key={c.id} style={s.card}>
      <Text style={s.title}>{c.course?.title}</Text>
      <Text selectable style={s.text}>{new Date(c.completionDate).toLocaleDateString()} · {c.verificationCode}</Text>
      <Button label="View verification" onPress={() => open(`${origin}/verify-certificate/${encodeURIComponent(c.verificationCode)}`)} />
    </View>)}
  </>
}

type Assessment = {
  id: string; title: string; courseTitle: string; timeLimit: number; passingScore: number
  attemptCount: number; retakeLimit: number; bestScore: number | null; passed: boolean
}
type Question = { id: string; type: string; question: string; options: string[] }
type Result = { score: number; passed: boolean; correct: number; total: number }

export function Assessments({ api }: { api: Client }) {
  const list = useResource<{ assessments: Assessment[] }>(api, 'me/assessments')
  const [selected, select] = useState<Assessment>()
  if (selected) return <Attempt api={api} item={selected} exit={() => { select(undefined); void list.load() }} />
  return <>
    <Text style={s.hero}>Assessments</Text><Status resource={list} />
    {list.data?.assessments.length === 0 && <Text style={s.text}>No assessments yet.</Text>}
    {list.data?.assessments.map(a => <View key={a.id} style={s.card}>
      <Text style={s.muted}>{a.courseTitle}</Text><Text style={s.title}>{a.title}</Text>
      <Text style={s.text}>{a.timeLimit} min · Pass at {a.passingScore}% · Attempts {a.attemptCount}/{a.retakeLimit}</Text>
      {a.bestScore != null && <Text style={s.text}>Best score: {a.bestScore}%</Text>}
      <Button label={a.passed ? 'Passed' : 'Start assessment'} disabled={a.passed || a.attemptCount >= a.retakeLimit} onPress={() => select(a)} />
    </View>)}
  </>
}

function Attempt({ api, item, exit }: { api: Client; item: Assessment; exit: () => void }) {
  const path = `me/assessments/${item.id}`
  const questions = useResource<{ assessment: { questions: Question[] } }>(api, path)
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({})
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [remaining, setRemaining] = useState(item.timeLimit * 60)
  const submitted = useRef(false)
  const submit = async () => {
    if (submitted.current) return
    submitted.current = true
    setBusy(true)
    try { setResult((await api<{ result: Result }>(`${path}/attempt`, { answers })).result) }
    catch (e) { setError((e as Error).message); submitted.current = false }
    finally { setBusy(false) }
  }
  useEffect(() => {
    if (!questions.data || result || !item.timeLimit) return
    const deadline = Date.now() + item.timeLimit * 60000
    const timer = setInterval(() => setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))), 1000)
    return () => clearInterval(timer)
  }, [questions.data, result, item.timeLimit])
  useEffect(() => {
    if (item.timeLimit && remaining === 0 && !error && !result) void submit()
  }, [remaining, error, result])
  if (result) return <>
    <Text style={s.hero}>{result.passed ? 'Passed' : 'Not passed'} · {result.score}%</Text>
    <Text style={s.text}>{result.correct} of {result.total} correct</Text>
    <Button label="Back to assessments" onPress={exit} />
  </>
  const locked = busy || (!!item.timeLimit && !remaining)
  return <>
    <Text style={s.title}>{item.title} · {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}</Text>
    <Status resource={questions} />
    {questions.data?.assessment.questions.map(q => {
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
        }) : <Field editable={!locked} placeholder="Answer" multiline value={String(answer ?? '')} onChangeText={set} />}
      </View>
    })}
    {!!error && <Text style={s.error}>{error}</Text>}
    {questions.data && <Button label="Submit answers" disabled={busy} onPress={submit} />}
    <Button label="Leave assessment" secondary disabled={busy} onPress={exit} />
  </>
}
