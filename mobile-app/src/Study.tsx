import React, { useEffect, useRef, useState } from 'react'
import { ScrollView, Share, Text, View } from 'react-native'
import { Client, Course, Enrollment, origin } from './api'
import { CourseLine } from './Catalogue'
import { date, t } from './i18n'
import { minutes } from './media'
import type { Go } from './navigation'
import { type Answers, type AnswerStore, attemptOver, secondsLeft } from './quiz'
import { Button, Empty, Failed, Field, openExternal, s, Status, useLeaveGuard, useResource } from './ui'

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
  /** The attempt in progress. It is not part of attemptCount. */
  attempt?: { id: string; remainingSeconds: number | null } | null
}
type Question = { id: string; type: string; question: string; options: string[] }
type Result = { score: number; passed: boolean; awaitingReview?: boolean; correct: number; total: number }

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
  /** Starts an attempt, or goes on with the one in progress. */
  const begin = async () => {
    setBusy(true)
    setError('')
    try {
      const { assessment } = await api<{ assessment: Assessment & { questions: Question[] } }>(`${path}/start`, {})
      const { id: attempt, remainingSeconds: left } = assessment.attempt!
      const deadline = left === null ? undefined : Date.now() + left * 1000
      setAnswers(await store?.read(attempt).catch(() => ({})) ?? {})
      submitted.current = false
      setRemaining(deadline && secondsLeft(deadline))
      setRunning({ id: attempt, questions: assessment.questions, deadline })
    } catch (e) {
      const over = attemptOver(e)
      setError(over ? t(over) : (e as Error).message)
    } finally { setBusy(false) }
  }
  // The clock is running, so go straight back to the questions. Only once: a later one would start a new attempt.
  const resumed = useRef(false)
  useEffect(() => {
    if (!item || resumed.current) return
    resumed.current = true
    if (item.attempt) void begin()
  }, [item])
  const submit = async () => {
    if (submitted.current || !running) return
    submitted.current = true
    setBusy(true)
    setError('')
    try {
      setResult((await api<{ result: Result }>(`${path}/attempt`, { attemptId: running.id, answers })).result)
      void store?.drop(running.id).catch(() => {})
    } catch (e) {
      const over = attemptOver(e)
      setError(over ? t(over) : (e as Error).message)
      if (over) {
        // Sending it again cannot help. The start page shows what is left.
        void store?.drop(running.id).catch(() => {})
        setRunning(undefined)
        void info.refresh()
      } else submitted.current = false
    } finally { setBusy(false) }
  }
  useEffect(() => {
    if (running && Object.keys(answers).length) void store?.keep(running.id, answers).catch(() => {})
  }, [running, answers, store])
  useEffect(() => {
    const deadline = running?.deadline
    if (!deadline || result) return
    const timer = setInterval(() => setRemaining(secondsLeft(deadline)), 1000)
    return () => clearInterval(timer)
  }, [running, result])
  useEffect(() => {
    if (running && remaining === 0 && !error && !result) void submit()
  }, [running, remaining, error, result])
  const answered = Object.values(answers).some(value => value.length)
  useLeaveGuard(answered && !!running && !result && {
    title: t('quiz.leaveTitle'), message: t('quiz.leaveText'), leave: t('common.leave'), stay: t('quiz.stay')
  })
  if (result) return <ScrollView contentContainerStyle={s.body}>
    <Text accessibilityRole="header" style={s.hero}>{result.awaitingReview ? t('quiz.awaiting') : `${t(result.passed ? 'quiz.passed' : 'quiz.notPassed')} · ${result.score}%`}</Text>
    <Text style={s.text}>{result.awaitingReview ? t('quiz.awaitingText') : t('quiz.correct', { correct: result.correct, total: result.total })}</Text>
    {!result.awaitingReview && running?.questions.some(q => q.type === 'essay') && <Text style={s.text}>{t('quiz.essay')}</Text>}
    <Button label={t('quiz.back')} onPress={exit} />
  </ScrollView>
  if (!running) return <ScrollView contentContainerStyle={s.body}>
    <Status resource={info} />
    {!!item && <>
      <Text style={s.muted}>{item.courseTitle}</Text>
      <Text accessibilityRole="header" style={s.hero}>{item.title}</Text>
      <Text style={s.text}>{[minutes(item.timeLimit) || t('quiz.untimed'), t('quiz.passMark', { score: item.passingScore }),
        t('quiz.attempts', { used: item.attemptCount, limit: item.retakeLimit })].join(' · ')}</Text>
      {item.timeLimit > 0 && !item.attempt && item.attemptCount < item.retakeLimit && <Text style={s.text}>{t('quiz.clockNote')}</Text>}
      <Failed error={error} />
      {(item.attempt || item.attemptCount < item.retakeLimit) &&
        <Button label={t(busy ? 'common.wait' : item.attempt ? 'quiz.resume' : 'quiz.start')} disabled={busy} onPress={begin} />}
    </>}
    <Button label={t('quiz.back')} secondary onPress={exit} />
  </ScrollView>
  const locked = busy || remaining === 0
  return <>
    {/* Above the questions, so that the time left, and why nothing was sent, stay in view. */}
    {!!item && <View style={[s.row, { paddingHorizontal: 18, paddingBottom: 8 }]}>
      <Text accessibilityRole="header" style={[s.title, { flex: 1 }]}>{item.title}</Text>
      {remaining !== undefined && <Text accessibilityRole="timer" style={[s.title, remaining <= 60 && { color: '#A23F38' }]}>{`${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`}</Text>}
    </View>}
    {!!error && <View style={{ paddingHorizontal: 18, paddingBottom: 8 }}><Failed error={error} /></View>}
    <ScrollView style={{ flex: 1 }} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
      {running.questions.map(q => {
        const answer = answers[q.id]
        const set = (value: string | string[]) => setAnswers(prev => ({ ...prev, [q.id]: value }))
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
      <Button label={t('quiz.submit')} disabled={busy} onPress={submit} />
      <Button label={t('quiz.leave')} secondary disabled={busy} onPress={exit} />
    </ScrollView>
  </>
}
