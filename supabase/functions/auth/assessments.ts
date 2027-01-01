import { requireAdmin, requireUser } from './identity.ts'
import { errorResponse, failure, json, readBody, relation, supabase } from './runtime.ts'
import { type QuestionRow } from './courses.ts'
import { correctAnswer } from './rules.ts'
import { pathId, uuid } from './users.ts'

const OPEN_GRACE_MS = 30_000 // expire_attempts in 202612280001 must agree

interface AttemptRow {
  id: string
  assessment_id: string
  score: number
  passed: boolean
  attempted_at: string
  status: string
  started_at: string | null
  deadline: string | null
  needs_review: boolean
  from_draft: boolean
}
const ATTEMPT_COLUMNS = 'id, assessment_id, score, passed, attempted_at, status, started_at, deadline, needs_review, from_draft'

/** An open attempt whose time is over has expired, also when its row does not say so yet. */
export function attemptState(row: { status: string; deadline: string | null }): 'open' | 'submitted' | 'expired' {
  if (row.status !== 'open') return row.status as 'submitted' | 'expired'
  return row.deadline && Date.parse(row.deadline) + OPEN_GRACE_MS < Date.now() ? 'expired' : 'open'
}

/** Runs a query on attempts again after closing those whose time is over, so that a saved draft gets its score. */
export async function settled<T extends { status: string; deadline: string | null }, E>(
  load: () => PromiseLike<{ data: T[] | null; error: E | null }>, user: string | null = null) {
  const first = await load()
  if (!first.data?.some((a) => a.status === 'open' && attemptState(a) === 'expired')) return first
  const { error } = await supabase.rpc('settle_attempts', { p_user: user })
  if (error) console.error('[ATTEMPTS_SETTLE_FAILED]', error.code, error.message)
  return load()
}

/** What a learner's attempts at one assessment add up to. An attempt in progress is not counted as used. */
function summary(rows: AttemptRow[]) {
  const open = rows.find((a) => attemptState(a) === 'open')
  const done = rows.filter((a) => a !== open)
  const best = done.filter((a) => !a.needs_review).sort((a, b) => b.score - a.score)[0]
  const review = done.find((a) => a.needs_review)
  const passed = done.some((a) => a.passed)
  const last = [...done].sort((a, b) => Date.parse(b.attempted_at) - Date.parse(a.attempted_at))[0]
  const expired = !!last && attemptState(last) === 'expired'
  return {
    attemptCount: done.length,
    bestScore: best?.score ?? null,
    passed,
    awaitingReview: !passed && !!review,
    lastAttemptAt: (best ?? review)?.attempted_at ?? null,
    // Nobody handed it in, so this may be the first that the learner hears of it.
    timedOut: expired || last?.from_draft ? { score: expired || last.needs_review ? null : last.score, scored: !expired } : null,
    attempt: open ? {
      id: open.id, startedAt: open.started_at, deadline: open.deadline,
      remainingSeconds: open.deadline ? Math.max(0, Math.ceil((Date.parse(open.deadline) - Date.now()) / 1000)) : null
    } : null
  }
}

export async function handleAdminAssessmentAttempts(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const { data, error } = await settled(() => supabase
    .from('assessment_attempts')
    .select('id, score, passed, attempted_at, status, deadline, needs_review, user_id, assessment_id, assessments!assessment_attempts_assessment_id_fkey(id, title, course_id, courses(id, title)), profiles!assessment_attempts_user_id_fkey(id, name)')
    .order('attempted_at', { ascending: false })
    .limit(500))
  if (error) return failure(500, 'ASSESSMENT_ATTEMPTS_LOAD_FAILED', 'Failed to load assessment attempts.', error)

  const attempts = (data ?? []).filter((row) => attemptState(row) !== 'open').map((row) => {
    const a = { ...row, profiles: relation(row.profiles), assessments: relation(row.assessments) }
    return {
      id: a.id,
      studentName: a.profiles?.name ?? 'Unknown',
      assessmentTitle: a.assessments?.title ?? 'Assessment',
      courseId: a.assessments?.course_id ?? null,
      courseTitle: relation(a.assessments?.courses)?.title ?? null,
      score: a.score,
      passed: a.passed,
      status: attemptState(a),
      awaitingReview: a.needs_review,
      attemptedAt: a.attempted_at
    }
  })
  return json({ attempts })
}

// ---------------------------------------------------------------------------
// Student: assessments
// ---------------------------------------------------------------------------

export async function handleMyAssessments(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  // Return all assessments for courses the student is enrolled in
  const { data: enrollments } = await supabase
    .from('enrollments')
    .select('course_id')
    .eq('user_id', guard.profile.id)

  const courseIds = (enrollments ?? []).map((e) => e.course_id)
  if (courseIds.length === 0) return json({ assessments: [] })

  const { data: assessments, error } = await supabase
    .from('assessments')
    .select('*, courses!assessments_course_id_fkey(id, title, slug, thumbnail)')
    .in('course_id', courseIds)
    .order('course_id')
  if (error) return failure(500, 'ASSESSMENT_LOAD_FAILED', 'Failed to load assessments.', error)

  const assessmentIds = (assessments ?? []).map((a) => a.id)
  const { data: attempts, error: attemptsError } = assessmentIds.length > 0
    ? await settled(() => supabase
        .from('assessment_attempts')
        .select(ATTEMPT_COLUMNS)
        .eq('user_id', guard.profile.id)
        .in('assessment_id', assessmentIds), guard.profile.id)
    : { data: [], error: null }
  if (attemptsError) return failure(500, 'ASSESSMENT_LOAD_FAILED', 'Failed to load assessments.', attemptsError)

  const result = (assessments ?? []).map((a) => ({
    id: a.id,
    courseId: a.course_id,
    courseTitle: (a.courses as { title: string } | null)?.title ?? '',
    courseSlug: (a.courses as { slug: string } | null)?.slug ?? '',
    courseThumbnail: (a.courses as { thumbnail: string | null } | null)?.thumbnail ?? undefined,
    title: a.title,
    description: a.description,
    timeLimit: a.time_limit,
    passingScore: a.passing_score,
    retakeLimit: a.retake_limit,
    ...summary((attempts as AttemptRow[]).filter((t) => t.assessment_id === a.id))
  }))

  return json({ assessments: result })
}

// The server requires an attempt to be started before submission, so time limits
// cannot be bypassed. ASSESSMENT_START_REQUIRED=false restores the old behaviour
// for clients that have not been updated yet.
const startRequired = () => Deno.env.get('ASSESSMENT_START_REQUIRED') !== 'false'
const REFUSED: Record<string, string> = {
  attempts_used: 'You have used all your attempts for this assessment.',
  attempt_not_started: 'Start the assessment before you submit it.',
  attempt_expired: 'The time for this attempt is over.',
  attempt_submitted: 'This attempt has already been submitted.',
  attempt_ended: 'This attempt has ended, so its answers can no longer be changed.',
  attempt_running: 'This attempt is still running.'
}
const refused = (code: string, result?: unknown) => json({ error: REFUSED[code], code, result }, 409)
const MAX_DRAFT = 100_000 // characters

/** The assessment in the request path, if the caller is enrolled in its course. */
async function enrolledAssessment(req: Request, position: number) {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const id = pathId(req, position)
  if (!id) return errorResponse(404, 'Assessment not found.')
  const { data: assessment } = await supabase
    .from('assessments')
    .select('*, courses!assessments_course_id_fkey(id, title, slug)')
    .eq('id', id)
    .single()
  if (!assessment) return errorResponse(404, 'Assessment not found.')

  const { data: enrollment } = await supabase
    .from('enrollments')
    .select('id')
    .eq('user_id', guard.profile.id)
    .eq('course_id', assessment.course_id)
    .maybeSingle()
  if (!enrollment) return errorResponse(403, 'You must be enrolled in this course to take this assessment.')

  const { data: questions, error } = await supabase
    .from('assessment_questions')
    .select('*')
    .eq('assessment_id', id)
    .order('position')
  if (error) return failure(500, 'ASSESSMENT_LOAD_FAILED', 'Failed to load the assessment.', error)
  return { id, user: guard.profile.id, assessment, questions: questions as QuestionRow[] }
}

/** The assessment as its learner sees it: without correct answers, which are revealed only after submitting. */
async function learnerView({ id, user, assessment, questions }: Exclude<Awaited<ReturnType<typeof enrolledAssessment>>, Response>) {
  const { data, error } = await settled(() => supabase
    .from('assessment_attempts')
    .select(ATTEMPT_COLUMNS)
    .eq('user_id', user)
    .eq('assessment_id', id), user)
  if (error) throw error
  const mine = summary(data as AttemptRow[])
  return {
    id: assessment.id,
    courseId: assessment.course_id,
    courseTitle: (assessment.courses as { title: string } | null)?.title ?? '',
    courseSlug: (assessment.courses as { slug: string } | null)?.slug ?? '',
    title: assessment.title,
    description: assessment.description,
    timeLimit: assessment.time_limit,
    passingScore: assessment.passing_score,
    retakeLimit: assessment.retake_limit,
    ...mine,
    questionCount: questions.length,
    questions: startRequired() && !mine.attempt ? [] : questions.map((q) => ({
      id: q.id,
      type: q.type,
      question: q.question,
      options: q.type === 'truefalse' ? ['True', 'False'] : q.options ?? [],
      explanation: null
    }))
  }
}

export async function handleGetAssessment(req: Request): Promise<Response> {
  const found = await enrolledAssessment(req, -1)
  return found instanceof Response ? found : json({ assessment: await learnerView(found) })
}

/** Starts the clock, or returns the attempt that is already running. With `attemptId` it only goes on with that one. */
export async function handleStartAssessment(req: Request): Promise<Response> {
  const found = await enrolledAssessment(req, -2)
  if (found instanceof Response) return found
  if (!found.questions.length) return errorResponse(422, 'This assessment has no questions yet.')

  const { attemptId } = await readBody(req)
  if (attemptId !== undefined && !uuid(attemptId)) return refused('attempt_not_started')
  const { data, error } = await supabase.rpc('start_attempt', {
    p_user: found.user, p_assessment: found.id, p_resume: uuid(attemptId)
  })
  if (error?.details && Object.hasOwn(REFUSED, error.details)) return refused(error.details)
  if (error) return failure(500, 'ASSESSMENT_START_FAILED', 'Could not start the assessment.', error)
  if (data.over) {
    return refused(data.over.status === 'expired' || data.over.from_draft ? 'attempt_expired' : 'attempt_submitted', resultView(found, data.over))
  }
  const assessment = await learnerView(found)
  // The database's own clock, which is also the one that checks the deadline.
  const attempt = { id: data.id, startedAt: data.started_at, deadline: data.deadline, remainingSeconds: data.remaining, answers: data.draft }
  return json({ assessment: { ...assessment, attempt } })
}

type Answers = Record<string, string | string[]>

/** Essays are never marked, so they are not part of the total. */
function grade(questions: QuestionRow[], answers: Answers, reveal: boolean) {
  const gradedAnswers = Object.fromEntries(questions.map((q) => {
    const given = answers[q.id] ?? ''
    return [q.id, {
      given,
      correct: reveal ? q.answer : null,
      isCorrect: correctAnswer(q.type, q.answer, given),
      explanation: reveal ? q.explanation ?? null : null
    }]
  }))
  return {
    gradedAnswers,
    correct: Object.values(gradedAnswers).filter((g) => g.isCorrect).length,
    total: questions.filter((q) => q.type !== 'essay').length
  }
}

/** Everything the learner answered, without anything that does not belong to the assessment. */
function readAnswers(value: unknown, questions: QuestionRow[]): Answers {
  if (typeof value !== 'object' || value === null) return {}
  const given = value as Record<string, unknown>
  return Object.fromEntries(questions.flatMap(({ id }) => {
    const answer = Object.hasOwn(given, id) ? given[id] : undefined
    return typeof answer === 'string' || (Array.isArray(answer) && answer.every((v) => typeof v === 'string')) ? [[id, answer]] : []
  }))
}

/** With nothing but essays there is no score to give. One without any text is not handed in as work. */
function mark(questions: QuestionRow[], answers: Answers) {
  const { correct, total } = grade(questions, answers, false)
  return {
    p_score: total ? Math.round((correct / total) * 100) : 0,
    p_review: !total && questions.some((q) => String(answers[q.id] ?? '').trim())
  }
}

interface StoredAttempt {
  id: string
  status: string
  attempted_at: string
  passed: boolean
  score: number
  answers: Answers
  needs_review: boolean
  from_draft: boolean
  certificate_id: string | null
  can_retry: boolean
}

function resultView({ assessment, questions }: { assessment: { passing_score: number }; questions: QuestionRow[] }, attempt: StoredAttempt) {
  if (attempt.status === 'expired') return undefined
  return {
    attemptId: attempt.id,
    score: attempt.score,
    passed: attempt.passed,
    awaitingReview: attempt.needs_review,
    fromDraft: attempt.from_draft,
    ...grade(questions, attempt.answers, attempt.passed || !attempt.can_retry),
    passingScore: assessment.passing_score ?? 70,
    attemptedAt: attempt.attempted_at,
    certificateIssued: !!attempt.certificate_id,
    certificateId: attempt.certificate_id ?? undefined
  }
}

/** Keeps the answers so far. They are scored if the time runs out before the attempt is submitted. */
export async function handleSaveDraft(req: Request): Promise<Response> {
  const found = await enrolledAssessment(req, -3)
  if (found instanceof Response) return found
  const body = await readBody(req)
  const attemptId = uuid(body.attemptId)
  if (!attemptId) return refused('attempt_not_started')
  const answers = readAnswers(body.answers, found.questions)
  if (JSON.stringify(answers).length > MAX_DRAFT) return json({ error: 'These answers are too long to save.', code: 'answers_too_large' }, 413)

  const { error } = await supabase.rpc('save_draft', {
    p_user: found.user, p_assessment: found.id, p_attempt: attemptId, p_answers: answers, ...mark(found.questions, answers)
  })
  if (error?.details === 'attempt_ended') return refused(error.details)
  if (error) return failure(500, 'DRAFT_SAVE_FAILED', 'Could not save your answers.', error)
  return json({ ok: true })
}

export async function handleSubmitAssessment(req: Request): Promise<Response> {
  const found = await enrolledAssessment(req, -2)
  if (found instanceof Response) return found
  const { id, user, questions } = found
  if (!questions.length) return errorResponse(422, 'This assessment has no questions yet.')

  const body = await readBody(req)
  // Newer clients name the attempt that they started.
  const attemptId = body.attemptId === undefined ? null : uuid(body.attemptId)
  // A device that has nothing newer than the stored draft must not overwrite it.
  const fromDraft = body.fromDraft === true
  if (!attemptId && (fromDraft || body.attemptId !== undefined)) return refused('attempt_not_started')

  const answers = readAnswers(body.answers, questions)
  const { data: attempt, error } = await supabase.rpc('record_attempt', {
    p_user: user, p_assessment: id, p_answers: answers, ...mark(questions, answers),
    p_attempt: attemptId, p_start_required: startRequired(), p_from_draft: fromDraft
  })
  if (error?.details && Object.hasOwn(REFUSED, error.details)) return refused(error.details)
  if (error || !attempt) return errorResponse(409, 'Cannot save attempt. Check enrollment and retake limit.')
  // What was stored counts: this may be the second time that the same attempt arrives.
  const result = resultView(found, attempt)
  return result ? json({ result }) : refused('attempt_expired')
}
