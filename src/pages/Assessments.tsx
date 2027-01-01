import { useEffect, useState, useCallback, useRef } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  AlertCircle, Award, BookOpen, CheckCircle2, ChevronLeft, ChevronRight,
  Clock, FileText, Loader2, RotateCcw, Trophy, XCircle
} from 'lucide-react'
import { useApp } from '../lib/store'
import { getStoredToken, studentApi } from '../lib/api/auth'
import { ApiError } from '../lib/api/client'
import { errorMessage } from '../lib/errorMessage'
import { attemptOver, DraftSync, dropAnswers, endedResult, finishAttempt, keepAnswers, loadAnswers } from '../lib/attempt'
import type { StudentAssessment, StudentAssessmentFull, AssessmentResult } from '../lib/api/auth'
import { Badge, Button, EmptyState, FormError, LoadError, ProgressBar } from '../components/ui'
import { cn } from '../lib/utils'

// ---------------------------------------------------------------------------
// Assessments list
// ---------------------------------------------------------------------------
export function Assessments() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const [assessments, setAssessments] = useState<StudentAssessment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const token = getStoredToken()
    if (!token) { setLoading(false); return }
    setLoading(true)
    setError(null)
    studentApi.listAssessments(token)
      .then((res) => setAssessments(res.assessments))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false))
  }, [attempt])

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">{t('assess.title')}</h1>
        <p className="mt-1 text-sm text-muted">{t('assess.subtitle')}</p>
      </div>

      {error && <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />}

      {!error && assessments.length === 0 && (
        <EmptyState
          icon={<CheckCircle2 className="h-8 w-8" />}
          title={t('assess.emptyTitle')}
          message={t('assess.emptyMessage')}
          action={<Link to="/discover" className="btn-primary">{t('asgn.browseCourses')}</Link>}
        />
      )}

      {assessments.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {assessments.map((a) => {
            const canRetake = a.attemptCount < a.retakeLimit
            const attemptsLeft = a.retakeLimit - a.attemptCount

            return (
              <div key={a.id} className="card flex flex-col gap-4 p-5">
                {/* Course badge */}
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-brand-50">
                    <BookOpen className="h-4 w-4 text-brand-700" />
                  </div>
                  <p className="truncate text-xs font-medium text-muted">{a.courseTitle}</p>
                </div>

                {/* Title + status */}
                <div className="flex-1">
                  <h2 className="font-display font-semibold text-ink">{a.title}</h2>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <span className="flex items-center gap-1 text-xs text-muted">
                      <Clock className="h-3.5 w-3.5" />
                      {a.timeLimit > 0 ? t('assess.minutes', { count: a.timeLimit }) : t('assess.untimed')}
                    </span>
                    <span className="flex items-center gap-1 text-xs text-muted">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t('assess.pass', { score: a.passingScore })}
                    </span>
                  </div>
                </div>

                {/* Best score */}
                {a.bestScore !== null && !a.awaitingReview && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-muted">
                      <span>{t('assess.youScored')}</span>
                      <span className={cn('font-semibold', a.passed ? 'text-success' : 'text-danger')}>
                        {a.bestScore}%
                      </span>
                    </div>
                    <ProgressBar
                      value={a.bestScore ?? 0}
                      className="bg-line"
                      barClassName={a.passed ? 'bg-success' : 'bg-danger'}
                    />
                    <div className="flex items-center gap-1.5">
                      {a.passed
                        ? <><Trophy className="h-3.5 w-3.5 text-success" /><span className="text-xs text-success">{t('assess.passed')}</span></>
                        : <><XCircle className="h-3.5 w-3.5 text-danger" /><span className="text-xs text-danger">{t('assess.keepPracticing')}</span></>
                      }
                    </div>
                  </div>
                )}

                {a.awaitingReview && <p className="text-xs text-muted">{t('assess.awaitingReviewDesc')}</p>}

                {/* Actions */}
                <div className="flex items-center gap-2 border-t border-line pt-3">
                  {a.passed || a.awaitingReview ? (
                    <>
                      {a.passed
                        ? <Badge color="success"><Trophy className="h-3 w-3" /> {t('assess.passed')}</Badge>
                        : <Badge color="line">{t('assess.awaitingReview')}</Badge>}
                      {canRetake && (
                        <Button variant="outline" className="ml-auto text-xs" onClick={() => nav(`/assessments/${a.id}`)}>
                          <RotateCcw className="h-3.5 w-3.5" /> {a.attempt ? t('assess.resume') : t('assess.retake')}
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      {canRetake
                        ? (
                          <Button variant="primary" className="w-full" onClick={() => nav(`/assessments/${a.id}`)}>
                            {a.attempt ? t('assess.resume') : a.attemptCount === 0 ? t('assess.start') : t('assess.retake')}
                          </Button>
                        )
                        : <Badge color="line">{t('assess.attemptsLeft', { count: 0 })}</Badge>
                      }
                    </>
                  )}
                  {canRetake && a.attemptCount > 0 && !a.passed && !a.awaitingReview && (
                    <span className="ml-auto text-xs text-muted">{t('assess.attemptsLeft', { count: attemptsLeft })}</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Assessment Player
// ---------------------------------------------------------------------------
type Phase = 'briefing' | 'playing' | 'result'

export function AssessmentPlayer() {
  const { id } = useParams<{ id: string }>()
  const nav = useNavigate()
  const { t } = useTranslation()

  const [assessment, setAssessment] = useState<StudentAssessmentFull | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [notFound, setNotFound] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)

  const [phase, setPhase] = useState<Phase>('briefing')
  const [current, setCurrent] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({})
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<AssessmentResult | null>(null)

  const { refreshCertificates, currentUser } = useApp()
  const userId = currentUser?.id
  // A time limit of 0 (or none) means the assessment is untimed.
  const timeLimit = assessment?.timeLimit ?? 0
  const timed = timeLimit > 0
  // The server's deadline by this device's clock, so a reload does not restart the time.
  const [deadline, setDeadline] = useState<number | null>(null)
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [starting, setStarting] = useState(false)
  const attemptId = assessment?.attempt?.id
  const [submitError, setSubmitError] = useState<string | null>(null)
  // True from the moment an attempt is sent until it fails, so one attempt is never sent twice.
  const submittedRef = useRef(false)
  const syncRef = useRef<DraftSync | null>(null)
  const questionRef = useRef<HTMLParagraphElement>(null)

  /** The attempt has ended. Shows what it was worth, or the start page with the reason. */
  const showEnd = useCallback((err: unknown) => {
    const ended = endedResult<AssessmentResult>(err)
    syncRef.current?.stop()
    setAssessment(prev => prev && { ...prev, attempt: null })
    if (ended) {
      setResult(ended)
      setPhase('result')
    } else {
      setSubmitError(t(attemptOver(err) === 'expired' ? 'assess.expired' : 'assess.attemptOver'))
      setPhase('briefing')
      setLoadAttempt((n) => n + 1)
    }
  }, [t])

  /** Goes on with the given attempt, or starts one. Only the learner's own click may start one. */
  const start = useCallback(async (resume?: string) => {
    const token = getStoredToken()
    if (!id || !token || !userId) return
    setStarting(true)
    setSubmitError(null)
    try {
      const { assessment: started } = await studentApi.startAssessment(token, id, resume)
      const running = started.attempt!
      const left = running.remainingSeconds
      syncRef.current?.stop()
      const sync = new DraftSync({
        draft: running.answers ?? {}, kept: loadAnswers(userId, running.id),
        send: async (next) => {
          const current = getStoredToken()
          if (!current) throw new Error('Signed out')
          return studentApi.saveDraft(current, id, running.id, next)
        },
        local: { keep: (next) => keepAnswers(userId, running.id, next), drop: () => dropAnswers(userId, running.id) },
        // Another device handed it in: ask for the result.
        ended: () => void submitRef.current(true)
      })
      syncRef.current = sync
      submittedRef.current = false
      setAssessment(started)
      setAnswers(sync.answers)
      setCurrent(0)
      setResult(null)
      setDeadline(left === null ? null : Date.now() + left * 1000)
      setSecondsLeft(left ?? 0)
      setPhase('playing')
    } catch (err) {
      if (resume && attemptOver(err)) {
        dropAnswers(userId, resume)
        showEnd(err)
      } else setSubmitError(attemptOver(err) ? t('assess.attemptOver') : errorMessage(err))
    } finally {
      setStarting(false)
    }
  }, [id, userId, t, showEnd])
  const startRef = useRef(start)
  startRef.current = start

  /** With `auto` nobody pressed the button: the time is up, or another device ended the attempt. */
  const handleSubmit = useCallback(async (auto = false) => {
    const token = getStoredToken()
    const sync = syncRef.current
    if (!id || !token || !userId || !attemptId || !sync || submittedRef.current) return
    submittedRef.current = true
    setSubmitting(true)
    setSubmitError(null)
    const send = (body: Parameters<typeof studentApi.submitAssessment>[3]) => studentApi.submitAssessment(token, id, attemptId, body)
    try {
      const res = auto
        ? await finishAttempt({
          sync, send, active: () => syncRef.current === sync,
          failed: (note) => setSubmitError(note ? t(note === 'saved' ? 'assess.retrySaved' : 'assess.retryUnsaved') : null)
        })
        : await send({ answers: sync.answers })
      if (!res || syncRef.current !== sync) return
      sync.stop()
      dropAnswers(userId, attemptId)
      if (res.result.certificateIssued) await refreshCertificates()
      setSubmitError(null)
      setAssessment(prev => prev && { ...prev, attempt: null, attemptCount: prev.attemptCount + 1 })
      setResult(res.result)
      setPhase('result')
    } catch (err: unknown) {
      if (syncRef.current !== sync) return
      if (attemptOver(err)) {
        // Sending it again cannot help.
        dropAnswers(userId, attemptId)
        showEnd(err)
        return
      }
      // The answers stay on screen so they can be sent again.
      submittedRef.current = false
      setSubmitError(`${t('assess.submitFailed')} (${errorMessage(err)})`)
    } finally {
      setSubmitting(false)
    }
  }, [id, userId, attemptId, t, refreshCertificates, showEnd])
  const submitRef = useRef(handleSubmit)
  submitRef.current = handleSubmit

  // Leaving the page sends what is left. The server scores it if nobody comes back in time.
  useEffect(() => () => {
    void syncRef.current?.flush()
    syncRef.current?.stop()
    syncRef.current = null
  }, [id])

  useEffect(() => {
    if (phase !== 'playing' || deadline === null) return
    // Count against a deadline: background tabs run timers late.
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setSecondsLeft(left)
      if (left === 0) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [phase, deadline])

  // Submit once when time runs out, with the answers as they are at that moment.
  const timeUp = phase === 'playing' && deadline !== null && secondsLeft === 0
  useEffect(() => {
    if (timeUp) void submitRef.current(true)
  }, [timeUp])

  // The button that was pressed is behind the new question, or gone.
  useEffect(() => { if (phase === 'playing') questionRef.current?.focus() }, [phase, current, loading])

  useEffect(() => {
    const token = getStoredToken()
    if (!id || !token) { setLoading(false); return }
    setLoading(true)
    setError(null)
    setNotFound(false)
    studentApi.getAssessment(token, id)
      .then((res) => {
        setAssessment(res.assessment)
        // The clock is running, so go straight back to the questions.
        if (res.assessment.attempt) return startRef.current(res.assessment.attempt.id)
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setNotFound(true)
        else setError(errorMessage(err))
      })
      .finally(() => setLoading(false))
  }, [id, loadAttempt])

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-brand-500" />
      </div>
    )
  }

  if (error || !assessment) {
    return (
      <div className="space-y-4 py-10 text-center">
        <h1 className="font-display text-2xl font-bold text-ink">{t('assess.title')}</h1>
        {error && !notFound
          ? <LoadError message={error} onRetry={() => setLoadAttempt((n) => n + 1)} />
          : <p className="text-sm text-danger">{t('assess.notFound')}</p>}
        <Button variant="outline" onClick={() => nav('/assessments')}>
          <ChevronLeft className="h-4 w-4" /> {t('assess.back')}
        </Button>
      </div>
    )
  }

  const questions = assessment.questions
  // The server sends these two in English.
  const optionText = (q: typeof questions[number], i: number) => q.type === 'truefalse' ? [t('assess.true'), t('assess.false')][i] : q.options[i]
  const totalQ = phase === 'playing' ? questions.length : assessment.questionCount

  // ── BRIEFING SCREEN ──────────────────────────────────────────────────────
  if (phase === 'briefing') {
    return (
      <div className="mx-auto max-w-xl space-y-6 py-8">
        <button
          onClick={() => nav('/assessments')}
          className="flex items-center gap-1 text-sm text-muted hover:text-ink"
        >
          <ChevronLeft className="h-4 w-4" /> {t('assess.back')}
        </button>

        <div className="card p-6 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-brand-50 text-brand-700">
            <Award className="h-8 w-8" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-ink">{assessment.title}</h1>
          <p className="mt-1 text-sm text-muted">{assessment.courseTitle}</p>
          {assessment.description && (
            <p className="mt-3 text-sm text-muted">{assessment.description}</p>
          )}

          <div className="mt-6 flex justify-around gap-4 border-t border-line pt-5 text-sm">
            <div className="space-y-1">
              <p className="font-semibold text-ink">{totalQ}</p>
              <p className="text-xs text-muted">{t('assess.questions', { count: totalQ })}</p>
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-ink">{assessment.passingScore}%</p>
              <p className="text-xs text-muted">{t('assess.pass', { score: assessment.passingScore })}</p>
            </div>
          </div>

          <ul className="mt-5 space-y-1.5 text-left text-sm text-muted">
            <li className="flex items-center gap-2">
              <Clock className="h-4 w-4 shrink-0 text-brand-500" />
              {timed ? t('assess.timeLimit', { count: timeLimit }) : t('assess.untimed')}
            </li>
            <li className="flex items-center gap-2">
              <RotateCcw className="h-4 w-4 shrink-0 text-brand-500" />
              {t('assess.retakes', { count: assessment.retakeLimit })}
            </li>
          </ul>

          {assessment.timedOut && !assessment.attempt && !submitError && (
            <p className="mt-4 text-left text-sm text-ink">
              {t(assessment.timedOut.scored ? 'assess.fromDraft' : 'assess.expired')}
              {assessment.timedOut.score !== null && ` ${t('assess.youScored')}: ${assessment.timedOut.score}%`}
            </p>
          )}
          {totalQ > 0 && assessment.attemptCount < assessment.retakeLimit && timed && !assessment.attempt && (
            <p className="mt-4 text-left text-sm text-muted">{t('assess.clockNote')}</p>
          )}
          {submitError && <div className="mt-4"><FormError>{submitError}</FormError></div>}

          {totalQ === 0 ? <p className="mt-6 text-sm text-muted">{t('assess.noQuestions')}</p> : assessment.attemptCount >= assessment.retakeLimit ? (
            <div className="mt-6 rounded-card border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
              {t('assess.attemptsUsed', { count: assessment.retakeLimit })}
            </div>
          ) : (
            <Button variant="primary"
              className="mt-6 w-full py-2.5"
              disabled={starting}
              onClick={() => void start(assessment.attempt?.id)}
            >
              {assessment.attempt ? t('assess.resume') : assessment.attemptCount === 0 ? t('assess.start') : t('assess.retake')}
            </Button>
          )}
        </div>
      </div>
    )
  }

  // ── RESULT SCREEN ────────────────────────────────────────────────────────
  if (phase === 'result' && result) {
    const pct = result.score
    return (
      <div className="mx-auto max-w-2xl space-y-6 py-8">
        <div className="card p-8 text-center">
          <div className={cn(
            'mx-auto flex h-20 w-20 items-center justify-center rounded-full',
            result.awaitingReview ? 'bg-brand-50 text-brand-700' : result.passed ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'
          )}>
            {result.awaitingReview
              ? <FileText className="h-10 w-10" />
              : result.passed
              ? <Trophy className="h-10 w-10" />
              : <XCircle className="h-10 w-10" />
            }
          </div>
          <h1 className="mt-5 font-display text-2xl font-bold text-ink">
            {result.awaitingReview ? t('assess.awaitingReview') : result.passed ? t('assess.passed') : t('assess.keepPracticing')}
          </h1>
          {result.fromDraft && <p className="mt-2 text-sm text-muted">{t('assess.fromDraft')}</p>}
          {result.awaitingReview ? <p className="mt-2 text-sm text-muted">{t('assess.awaitingReviewDesc')}</p> : <>
          <p className="mt-1 text-4xl font-bold text-ink">{pct}%</p>
          <p className="mt-1 text-sm text-muted">
            {t('assess.scoredOf', { correct: result.correct, total: result.total })}
          </p>
          <p className="mt-1 text-xs text-muted">
            {t('assess.passingScore', { score: result.passingScore })}
          </p>

          <ProgressBar
            value={pct}
            className="mt-5 bg-line"
            barClassName={result.passed ? 'bg-success' : 'bg-danger'}
          />
          {questions.some((q) => q.type === 'essay') && <p className="mt-3 text-xs text-muted">{t('assess.essayNote')}</p>}
          </>}

          {(result.passed || result.awaitingReview) && (result.certificateIssued || result.certificateId) && (
            <div className="mt-6 rounded-card border border-success/30 bg-success/5 p-5 text-center">
              <div className="flex items-center justify-center gap-2 font-semibold text-success">
                <Award className="h-6 w-6" />
                <span className="text-base">{t('assess.certificateEarned', 'Certificate Earned!')}</span>
              </div>
              {result.passed && <p className="mt-1 text-xs text-muted">
                {t('assess.certificateEarnedDesc', { score: result.passingScore })}
              </p>}
              {result.certificateId && (
                <Button variant="primary" className="mt-3" onClick={() => nav(`/certificates/${result.certificateId}`)}>
                  <Award className="h-4 w-4" /> {t('assess.viewCertificate', 'View Certificate')}
                </Button>
              )}
            </div>
          )}

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {!result.passed && !result.awaitingReview && assessment.attemptCount < assessment.retakeLimit && (
              <Button variant="primary" onClick={() => { setResult(null); setPhase('briefing') }}>
                <RotateCcw className="h-4 w-4" /> {t('assess.retake')}
              </Button>
            )}
            <Button variant="outline" onClick={() => nav(`/courses/${assessment.courseSlug}`)}>
              <BookOpen className="h-4 w-4" /> {t('assess.backToCourse')}
            </Button>
            <Button variant="outline" onClick={() => nav('/assessments')}>
              {t('assess.back')}
            </Button>
          </div>
        </div>

        {/* Answer review */}
        <div className="card divide-y divide-line">
          <h2 className="px-6 py-4 font-semibold text-ink">{t('assess.review')}</h2>
          {questions.map((q, qi) => {
            const graded = result.gradedAnswers[q.id]
            if (!graded) return null
            const isEssay = q.type === 'essay'
            // Choice answers are option positions: a list, or joined with "|" for several correct options.
            const answerText = (value: string | string[] | null | undefined) => {
              if (!value?.length) return '—'
              if (!['mc', 'truefalse', 'multi'].includes(q.type)) return Array.isArray(value) ? value.join(', ') : value
              return (Array.isArray(value) ? value : value.split('|')).map((i) => optionText(q, Number(i)) ?? i).join(', ')
            }
            return (
              <div key={q.id} className="px-6 py-4">
                <div className="flex items-start gap-3">
                  <span className={cn(
                    'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold',
                    isEssay ? 'bg-line text-muted' : graded.isCorrect ? 'bg-success text-white' : 'bg-danger text-white'
                  )}>
                    {isEssay ? '?' : graded.isCorrect ? '✓' : '✗'}
                  </span>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-ink">{qi + 1}. {q.question}</p>
                    <p className="mt-1 text-xs text-muted">
                      {t('assess.yourAnswer')} <span className="font-medium text-ink">
                        {answerText(graded.given)}
                      </span>
                    </p>
                    {!graded.isCorrect && !isEssay && graded.correct && (
                      <p className="mt-0.5 text-xs text-muted">
                        {t('assess.correctAnswer')} <span className="font-medium text-success">
                          {answerText(graded.correct)}
                        </span>
                      </p>
                    )}
                    {graded.explanation && (
                      <p className="mt-1 text-xs text-muted italic">{graded.explanation}</p>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  // ── PLAYING SCREEN ───────────────────────────────────────────────────────
  const q = questions[current]
  const progressPct = Math.round(((current + 1) / totalQ) * 100)
  const minutesLeft = Math.floor(secondsLeft / 60)
  const secsLeft = secondsLeft % 60
  const timeWarning = secondsLeft <= 60

  const setAnswer = (val: string | string[]) => {
    if (timeUp || submitting) return
    const next = { ...answers, [q.id]: val }
    setAnswers(next)
    syncRef.current?.edit(next)
  }

  const toggleMulti = (option: string) => {
    const current = (answers[q.id] as string[] | undefined) ?? []
    const next = current.includes(option)
      ? current.filter((v) => v !== option)
      : [...current, option]
    setAnswer(next)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 py-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-muted">{assessment.title}</p>
          <p className="text-sm font-semibold text-ink">
            {t('assess.questionOf', { current: current + 1, total: totalQ })}
          </p>
        </div>
        {/* Read out once a minute at the end, not every second. */}
        {timed && <p role="status" className="sr-only">
          {timeUp ? t('assess.timeUp') : secondsLeft <= 300 && t('assess.minLeft', { count: Math.ceil(secondsLeft / 60) })}
        </p>}
        {timed && <div role="timer" className={cn(
          'flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold tabular-nums',
          timeWarning
            ? 'border-danger/40 bg-danger/5 text-danger'
            : 'border-line bg-surface text-ink'
        )}>
          <Clock className="h-4 w-4" />
          {timeUp ? t('assess.timeUp') : `${minutesLeft}:${String(secsLeft).padStart(2, '0')}`}
        </div>}
      </div>

      {submitError && (
        <div className="space-y-2">
          <FormError>{submitError}</FormError>
          {!submitting && <Button variant="primary" onClick={() => void handleSubmit(timeUp)}>{t('common.retry')}</Button>}
        </div>
      )}

      {/* Progress bar */}
      <div className="space-y-1">
        <ProgressBar value={progressPct} className="bg-line" barClassName="bg-brand-500" />
        <p className="text-right text-xs text-muted">{t('assess.progress', { pct: progressPct })}</p>
      </div>

      {/* Question card */}
      <div className="card p-6">
        <p id="question" ref={questionRef} tabIndex={-1} className="scroll-mt-24 font-medium text-ink outline-none">{q.question}</p>

        <div role="group" aria-labelledby="question" className="mt-5 space-y-2.5">
          {/* Multiple choice */}
          {(q.type === 'mc' || q.type === 'truefalse') && q.options.map((opt, oi) => {
            const selected = answers[q.id] === String(oi)
            return (
              <button
                key={oi}
                aria-pressed={selected}
                onClick={() => setAnswer(String(oi))}
                className={cn(
                  'flex w-full items-center gap-3 rounded-control border px-4 py-3 text-left text-sm transition-colors',
                  selected
                    ? 'border-brand-500 bg-brand-50 text-brand-700'
                    : 'border-line hover:border-brand-300 hover:bg-brand-50/40'
                )}
              >
                <span className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-bold',
                  selected ? 'border-brand-500 bg-brand-500 text-white' : 'border-line'
                )}>
                  {selected ? '✓' : String.fromCharCode(65 + oi)}
                </span>
                {optionText(q, oi)}
              </button>
            )
          })}

          {/* Multi-select */}
          {q.type === 'multi' && q.options.map((opt, oi) => {
            const sel = ((answers[q.id] as string[] | undefined) ?? []).includes(String(oi))
            return (
              <button
                key={oi}
                aria-pressed={sel}
                onClick={() => toggleMulti(String(oi))}
                className={cn(
                  'flex w-full items-center gap-3 rounded-control border px-4 py-3 text-left text-sm transition-colors',
                  sel
                    ? 'border-brand-500 bg-brand-50 text-brand-700'
                    : 'border-line hover:border-brand-300 hover:bg-brand-50/40'
                )}
              >
                <span className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-control border text-xs',
                  sel ? 'border-brand-500 bg-brand-500 text-white' : 'border-line'
                )}>
                  {sel ? '✓' : ''}
                </span>
                {opt}
              </button>
            )
          })}

          {/* Short / Fill / Essay */}
          {(q.type === 'short' || q.type === 'fill' || q.type === 'essay') && (
            <>
              <p className="text-xs text-muted">
                {q.type === 'essay' ? `${t('assess.briefResponse')} ${t('assess.essayNote')}` : t('assess.typeAnswer')}
              </p>
              {q.type === 'essay'
                ? (
                  <textarea
                    rows={5}
                    aria-labelledby="question"
                    value={(answers[q.id] as string) ?? ''}
                    onChange={(e) => setAnswer(e.target.value)}
                    placeholder={t('assess.yourAnswerPlaceholder')}
                    className="input-base resize-none"
                  />
                )
                : (
                  <input
                    type="text"
                    aria-labelledby="question"
                    value={(answers[q.id] as string) ?? ''}
                    onChange={(e) => setAnswer(e.target.value)}
                    placeholder={t('assess.typeAnswerPlaceholder')}
                    className="input-base"
                  />
                )
              }
            </>
          )}
        </div>
      </div>

      {/* Navigation */}
      <div className="flex items-center justify-between gap-3">
        <Button
          variant="outline"
          disabled={current === 0}
          onClick={() => setCurrent((c) => c - 1)}
        >
          <ChevronLeft className="h-4 w-4" /> {t('assess.previous')}
        </Button>

        {current < totalQ - 1 ? (
          <Button variant="primary" onClick={() => setCurrent((c) => c + 1)}>
            {t('assess.nextQuestion')} <ChevronRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button variant="primary"
            disabled={submitting}
            onClick={() => {
              if (window.confirm(t('assess.confirmSubmit'))) {
                void handleSubmit()
              }
            }}
          >
            {submitting
              ? <><Loader2 className="h-4 w-4 animate-spin" /> {t('common.submitting')}</>
              : <><CheckCircle2 className="h-4 w-4" /> {t('assess.submitAssessment')}</>
            }
          </Button>
        )}
      </div>

      {/* Question dots */}
      <div className="flex flex-wrap justify-center gap-0.5">
        {questions.map((_, qi) => (
          <button
            key={qi}
            type="button"
            onClick={() => setCurrent(qi)}
            className="flex h-6 w-6 items-center justify-center"
            aria-label={t('assess.questionOf', { current: qi + 1, total: totalQ })}
          >
            <span
              className={cn(
                'h-2.5 w-2.5 rounded-full transition-colors',
                qi === current
                  ? 'bg-brand-500 scale-125'
                  : answers[questions[qi].id] !== undefined
                    ? 'bg-brand-200'
                    : 'bg-line'
              )}
            />
          </button>
        ))}
      </div>
    </div>
  )
}
