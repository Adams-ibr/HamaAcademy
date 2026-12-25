import React, { useEffect, useRef, useState } from 'react'
import { ScrollView, Share, Text, View } from 'react-native'
import { Client, Course, Enrollment, origin } from './api'
import { CourseLine } from './Catalogue'
import { date, t } from './i18n'
import { minutes } from './media'
import type { Go } from './navigation'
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
  attemptCount: number; retakeLimit: number; bestScore: number | null; passed: boolean
}
type Question = { id: string; type: string; question: string; options: string[] }
type Result = { score: number; passed: boolean; correct: number; total: number }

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
      <Button label={t(a.passed ? 'quiz.passed' : 'quiz.start')} disabled={a.passed || a.attemptCount >= a.retakeLimit} onPress={() => go({ name: 'Quiz', id: a.id })} />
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
    title: t('quiz.leaveTitle'), message: t('quiz.leaveText'), leave: t('common.leave'), stay: t('quiz.stay')
  })
  if (result) return <ScrollView contentContainerStyle={s.body}>
    <Text accessibilityRole="header" style={s.hero}>{t(result.passed ? 'quiz.passed' : 'quiz.notPassed')} · {result.score}%</Text>
    <Text style={s.text}>{t('quiz.correct', { correct: result.correct, total: result.total })}</Text>
    {item?.questions.some(q => q.type === 'essay') && <Text style={s.text}>{t('quiz.essay')}</Text>}
    <Button label={t('quiz.back')} onPress={exit} />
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
      <Status resource={questions} />
      {item?.questions.map(q => {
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
      {!!item && <Button label={t('quiz.submit')} disabled={busy} onPress={submit} />}
      <Button label={t('quiz.leave')} secondary disabled={busy} onPress={exit} />
    </ScrollView>
  </>
}
