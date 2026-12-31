import React, { useEffect, useRef, useState } from 'react'
import { ScrollView, Share, Text, View } from 'react-native'
import { Client, Course, Enrollment, origin } from './api'
import { CourseLine } from './Catalogue'
import { date, t } from './i18n'
import { minutes } from './media'
import type { Go } from './navigation'
import { type Answers, type AnswerStore, attemptOver, DraftSync, endedResult, finishAttempt, secondsLeft, timeoutNote } from './quiz'
import { Button, Empty, Failed, Field, openExternal, s, Status, useLeaveGuard, useResource } from './ui'
import { useTheme } from './theme'

export function Library({ api, go }: { api: Client; go: Go }) {
  const mine = useResource<{ enrollments: Enrollment[] }>(api, 'me/enrollments')
  return <>
    <Text accessibilityRole="header" style={s.hero}>{t('study.title')}</Text>
    <Status resource={mine} />
    {mine.data?.enrollments.length === 0 && <Empty title={t('common.noCourses')} text={t('study.emptyText')}>
      <Button label={t('common.findCourse')} onPress={() => go('Courses')} /></Empty>}
    {mine.data?.enrollments.map(e => <View key={e.courseId} style={s.card}>
      <CourseLine course={e.course ?? {}} note={t('lesson.percent', { percent: e.progress })} onPress={() => go({ name: 'Contents', id: e.courseId })} />
      <Button label={t(e.progress ? 'common.continueLearning' : 'study.start')} onPress={() => go({ name: 'Contents', id: e.courseId })} />
    </View>)}
    {(['Assignments', 'Assessments', 'Community', 'Certificates'] as const).map(label =>
      <Button key={label} secondary label={t(`page.${label}`)} onPress={() => go(label)} />)}
  </>
}

export function Certificates({ api, student }: { api: Client; student: string }) {
  type Certificate = { id: string; verificationCode: string; course?: Course; completionDate: string }
  const resource = useResource<{ certificates: Certificate[] }>(api, 'me/certificates')
  return <>
    <Text accessibilityRole="header" style={s.hero}>{t('page.Certificates')}</Text><Status resource={resource} />
    {resource.data?.certificates.length === 0 && <Empty title={t('certificate.empty')} text={t('certificate.emptyText')} />}
    {resource.data?.certificates.map(c => {
      const link = `${origin}/verify-certificate/${encodeURIComponent(c.verificationCode)}`
      const title = c.course?.title ?? t('certificate.course')
      return <View key={c.id} style={s.card}>
        <Text style={s.muted}>{t('certificate.heading')}</Text>
        <Text style={s.title}>{title}</Text>
        <Text style={s.text}>{t('certificate.awarded', { name: student })}</Text>
        <Text style={s.text}>{t('certificate.completed', { date: date(c.completionDate) })}</Text>
        <Text selectable style={s.muted}>{c.verificationCode}</Text>
        <Text selectable style={s.muted}>{link}</Text>
        <Button label={t('certificate.share')} onPress={() => { Share.share({ message: t('certificate.message', { title, link }) }).catch(() => {}) }} />
        <Button secondary label={t('certificate.open')} onPress={() => openExternal(link)} />
      </View>
    })}
  </>
}

type Assessment = {
  id: string; title: string; courseTitle: string; timeLimit: number; passingScore: number
  attemptCount: number; retakeLimit: number; bestScore: number | null; passed: boolean; awaitingReview?: boolean
  /** The last attempt ran out before it was handed in. */
  timedOut?: { score: number | null; scored: boolean } | null
  /** The attempt in progress. It is not part of attemptCount. */
  attempt?: { id: string; remainingSeconds: number | null; /** The draft on the server, when starting. */ answers?: Answers } | null
}
type Question = { id: string; type: string; question: string; options: string[] }
type Result = { score: number; passed: boolean; awaitingReview?: boolean; fromDraft?: boolean; correct: number; total: number }

export function Assessments({ api, go }: { api: Client; go: Go }) {
  const list = useResource<{ assessments: Assessment[] }>(api, 'me/assessments')
  return <>
    <Text accessibilityRole="header" style={s.hero}>{t('page.Assessments')}</Text><Status resource={list} />
    {list.data?.assessments.length === 0 && <Empty title={t('quiz.empty')} text={t('quiz.emptyText')} />}
    {list.data?.assessments.map(a => <View key={a.id} style={s.card}>
      <Text style={s.muted}>{a.courseTitle}</Text><Text style={s.title}>{a.title}</Text>
      <Text style={s.text}>{[minutes(a.timeLimit) || t('quiz.untimed'), t('quiz.passMark', { score: a.passingScore }),
        t('quiz.attempts', { used: a.attemptCount, limit: a.retakeLimit })].join(' · ')}</Text>
      {a.bestScore != null && <Text style={s.text}>{t('quiz.best', { score: a.bestScore })}</Text>}
      {a.awaitingReview && <Text style={s.text}>{t('quiz.awaiting')}</Text>}
      <Button label={t(a.passed ? 'quiz.passed' : a.attempt ? 'quiz.resume' : 'quiz.start')} disabled={a.passed || a.awaitingReview || a.attemptCount >= a.retakeLimit} onPress={() => go({ name: 'Quiz', id: a.id })} />
    </View>)}
  </>
}

type Running = { id: string; questions: Question[]; /** By this phone's clock. */ deadline?: number }

export function Attempt({ api, id, exit, store }: { api: Client; id: string; exit: () => void; store?: AnswerStore }) {
  const { palette } = useTheme()
  const path = `me/assessments/${id}`
  const info = useResource<{ assessment: Assessment }>(api, path)
  const item = info.data?.assessment
  const [running, setRunning] = useState<Running>()
  const [answers, setAnswers] = useState<Answers>({})
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [remaining, setRemaining] = useState<number>()
  const submitted = useRef(false)
  const sync = useRef<DraftSync>(undefined)
  /** The attempt has ended. Shows what it was worth, or the start page with the reason. */
  const showEnd = (attempt: string, e: unknown) => {
    void store?.drop(attempt).catch(() => {})
    sync.current?.stop()
    const ended = endedResult<Result>(e)
    if (ended) return setResult(ended)
    setError(t(attemptOver(e) ?? 'quiz.over'))
    setRunning(undefined)
    void info.refresh()
  }
  /** Goes on with the given attempt, or starts one. Only the student's own tap may start one. */
  const begin = async (resume?: string) => {
    setBusy(true)
    setError('')
    try {
      const { assessment } = await api<{ assessment: Assessment & { questions: Question[] } }>(`${path}/start`, { attemptId: resume })
      const { id: attempt, remainingSeconds: left, answers: draft = {} } = assessment.attempt!
      const deadline = left === null ? undefined : Date.now() + left * 1000
      const kept = await store?.read(attempt).catch(() => ({})) ?? {}
      if (!alive.current) return
      sync.current?.stop()
      sync.current = new DraftSync({
        draft, kept, send: next => api(`${path}/attempt/draft`, { attemptId: attempt, answers: next }, 'PUT'),
        local: { keep: next => void store?.keep(attempt, next).catch(() => {}), drop: () => void store?.drop(attempt).catch(() => {}) },
        // Another device handed it in: ask for the result.
        ended: () => void latestSubmit.current(true)
      })
      setAnswers(sync.current.answers)
      submitted.current = false
      setRemaining(deadline && secondsLeft(deadline))
      setRunning({ id: attempt, questions: assessment.questions, deadline })
    } catch (e) {
      const over = attemptOver(e)
      if (resume && over) showEnd(resume, e)
      else setError(over ? t(over) : (e as Error).message)
    } finally { setBusy(false) }
  }
  // The clock is running, so go straight back to the questions.
  const resumed = useRef(false)
  useEffect(() => {
    if (!item || resumed.current) return
    resumed.current = true
    if (item.attempt) void begin(item.attempt.id)
  }, [item])
  /** With `auto` nobody pressed the button: the time is up, or another device ended the attempt. */
  const submit = async (auto = false) => {
    const drafts = sync.current
    if (submitted.current || !running || !drafts) return
    submitted.current = true
    setBusy(true)
    setError('')
    const send = (body: object) => api<{ result: Result }>(`${path}/attempt`, { attemptId: running.id, ...body })
    try {
      const done = auto ? await finishAttempt({
        sync: drafts, send, active: () => alive.current,
        failed: note => setError(note ? t(note === 'saved' ? 'quiz.retrySaved' : 'quiz.retryUnsaved') : '')
      }) : await send({ answers: drafts.answers })
      if (!done) return
      drafts.stop()
      setError('')
      setResult(done.result)
      void store?.drop(running.id).catch(() => {})
    } catch (e) {
      if (attemptOver(e)) showEnd(running.id, e)
      else { setError((e as Error).message); submitted.current = false }
    } finally { setBusy(false) }
  }
  const latestSubmit = useRef(submit)
  latestSubmit.current = submit
  const alive = useRef(true)
  // Leaving sends what is left. The server scores it if nobody comes back in time.
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      void sync.current?.flush()
      sync.current?.stop()
    }
  }, [])
  useEffect(() => {
    const deadline = running?.deadline
    if (!deadline || result) return
    const timer = setInterval(() => setRemaining(secondsLeft(deadline)), 1000)
    return () => clearInterval(timer)
  }, [running, result])
  useEffect(() => {
    if (running && remaining === 0 && !result) void latestSubmit.current(true)
  }, [running, remaining === 0, result])
  const note = item && timeoutNote(item)
  const answered = Object.values(answers).some(value => value.length)
  useLeaveGuard(answered && !!running && !result && {
    title: t('quiz.leaveTitle'), message: t('quiz.leaveText'), leave: t('common.leave'), stay: t('quiz.stay')
  })
  if (result) return <ScrollView contentContainerStyle={s.body}>
    <Text accessibilityRole="header" style={s.hero}>{result.awaitingReview ? t('quiz.awaiting') : `${t(result.passed ? 'quiz.passed' : 'quiz.notPassed')} · ${result.score}%`}</Text>
    {result.fromDraft && <Text style={s.text}>{t('quiz.fromDraft')}</Text>}
    <Text style={s.text}>{result.awaitingReview ? t('quiz.awaitingText') : result.total ? t('quiz.correct', { correct: result.correct, total: result.total }) : t('quiz.blank')}</Text>
    {!result.awaitingReview && !!result.total && running?.questions.some(q => q.type === 'essay') && <Text style={s.text}>{t('quiz.essay')}</Text>}
    <Button label={t('quiz.back')} onPress={exit} />
  </ScrollView>
  if (!running) return <ScrollView contentContainerStyle={s.body}>
    <Status resource={info} />
    {!!item && <>
      <Text style={s.muted}>{item.courseTitle}</Text>
      <Text accessibilityRole="header" style={s.hero}>{item.title}</Text>
      <Text style={s.text}>{[minutes(item.timeLimit) || t('quiz.untimed'), t('quiz.passMark', { score: item.passingScore }),
        t('quiz.attempts', { used: item.attemptCount, limit: item.retakeLimit })].join(' · ')}</Text>
      {item.bestScore != null && <Text style={s.text}>{t('quiz.best', { score: item.bestScore })}</Text>}
      {item.timeLimit > 0 && !item.attempt && item.attemptCount < item.retakeLimit && <Text style={s.text}>{t('quiz.clockNote')}</Text>}
      {error ? <Failed error={error} /> : !!note &&
        <Text style={s.text}>{t(note)}{item.timedOut?.score != null && ` ${t('quiz.scored', { score: item.timedOut.score })}`}</Text>}
      {(item.attempt || item.attemptCount < item.retakeLimit) &&
        <Button label={t(busy ? 'common.wait' : item.attempt ? 'quiz.resume' : 'quiz.start')} disabled={busy} onPress={() => begin(item.attempt?.id)} />}
    </>}
    <Button label={t('quiz.back')} secondary onPress={exit} />
  </ScrollView>
  const locked = busy || remaining === 0
  return <>
    {/* Above the questions, so that the time left, and why nothing was sent, stay in view. */}
    {!!item && <View style={[s.row, { paddingHorizontal: 18, paddingBottom: 8 }]}>
      <Text accessibilityRole="header" style={[s.title, { flex: 1 }]}>{item.title}</Text>
      {remaining !== undefined && <Text accessibilityRole="timer" style={[s.title, remaining <= 60 && { color: palette.error }]}>{`${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`}</Text>}
    </View>}
    {!!error && <View style={{ paddingHorizontal: 18, paddingBottom: 8 }}><Failed error={error} /></View>}
    <ScrollView style={{ flex: 1 }} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
      {running.questions.map(q => {
        const answer = answers[q.id]
        const set = (value: string | string[]) => {
          const next = { ...answers, [q.id]: value }
          setAnswers(next)
          sync.current?.edit(next)
        }
        return <View key={q.id} style={s.card}>
          <Text style={s.title}>{q.question}</Text>
          {['mc','multi','truefalse'].includes(q.type) ? q.options.map((option, i) => {
            const index = String(i)
            const values = Array.isArray(answer) ? answer : []
            const checked = answer === index || values.includes(index)
            // The server always sends these two in English.
            const label = q.type === 'truefalse' ? t(i ? 'quiz.false' : 'quiz.true') : option
            return <Button key={i} label={label} selected={checked} secondary={!checked} disabled={locked} onPress={() =>
              set(q.type !== 'multi' ? index : checked ? values.filter(v => v !== index) : [...values, index])} />
          }) : <Field editable={!locked} label={t('common.yourAnswer')} placeholder={t('common.typeAnswer')} multiline
            hint={q.type === 'essay' ? t('quiz.essay') : undefined} value={String(answer ?? '')} onChangeText={set} />}
        </View>
      })}
      <Button label={t(busy ? 'common.wait' : 'quiz.submit')} disabled={busy} onPress={() => submit(remaining === 0)} />
      <Button label={t('quiz.leave')} secondary disabled={busy && remaining !== 0} onPress={exit} />
    </ScrollView>
  </>
}
