import { requireAdmin, requireUser } from './identity.ts'
import { errorResponse, json, readBody, relation, supabase } from './runtime.ts'
import { type QuestionRow } from './courses.ts'
import { correctAnswer } from './rules.ts'

export async function handleAdminAssessmentAttempts(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('assessment_attempts')
    .select('id, score, passed, attempted_at, user_id, assessment_id, assessments!assessment_attempts_assessment_id_fkey(id, title, course_id, courses(id, title)), profiles!assessment_attempts_user_id_fkey(id, name)')
    .order('attempted_at', { ascending: false })
    .limit(500)
  if (error) return errorResponse(500, 'Failed to load assessment attempts: ' + error.message)

  const attempts = (data ?? []).map((row) => {
    const a = { ...row, profiles: relation(row.profiles), assessments: relation(row.assessments) }
    return {
      id: a.id,
      studentName: a.profiles?.name ?? 'Unknown',
      assessmentTitle: a.assessments?.title ?? 'Assessment',
      courseId: a.assessments?.course_id ?? null,
      courseTitle: relation(a.assessments?.courses)?.title ?? null,
      score: a.score,
      passed: a.passed,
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
  if (error) return errorResponse(500, 'Failed to load assessments: ' + error.message)

  // Fetch the student's best attempt for each assessment
  const assessmentIds = (assessments ?? []).map((a) => a.id)
  const { data: attempts } = assessmentIds.length > 0
    ? await supabase
        .from('assessment_attempts')
        .select('assessment_id, score, passed, attempted_at')
        .eq('user_id', guard.profile.id)
        .in('assessment_id', assessmentIds)
        .order('score', { ascending: false })
    : { data: [] }

  const bestAttempt = new Map<string, { score: number; passed: boolean; attemptedAt: string }>()
  for (const a of (attempts ?? [])) {
    if (!bestAttempt.has(a.assessment_id)) {
      bestAttempt.set(a.assessment_id, { score: a.score, passed: a.passed, attemptedAt: a.attempted_at })
    }
  }

  const attemptCounts = new Map<string, number>()
  for (const a of (attempts ?? [])) {
    attemptCounts.set(a.assessment_id, (attemptCounts.get(a.assessment_id) ?? 0) + 1)
  }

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
    attemptCount: attemptCounts.get(a.id) ?? 0,
    bestScore: bestAttempt.get(a.id)?.score ?? null,
    passed: bestAttempt.get(a.id)?.passed ?? false,
    lastAttemptAt: bestAttempt.get(a.id)?.attemptedAt ?? null
  }))

  return json({ assessments: result })
}

export async function handleGetAssessment(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const id = url.pathname.split('/').filter(Boolean).at(-1) ?? ''
  if (!id) return errorResponse(422, 'Assessment id is required.')

  const { data: assessment, error } = await supabase
    .from('assessments')
    .select('*, courses!assessments_course_id_fkey(id, title, slug)')
    .eq('id', id)
    .single()
  if (error || !assessment) return errorResponse(404, 'Assessment not found.')

  // Verify the student is enrolled in the course
  const { data: enrollment } = await supabase
    .from('enrollments')
    .select('id')
    .eq('user_id', guard.profile.id)
    .eq('course_id', assessment.course_id)
    .maybeSingle()
  if (!enrollment) return errorResponse(403, 'You must be enrolled in this course to take this assessment.')

  const { data: questions } = await supabase
    .from('assessment_questions')
    .select('*')
    .eq('assessment_id', id)
    .order('position')

  // Check attempt count vs retake limit
  const { count: attemptCount } = await supabase
    .from('assessment_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', guard.profile.id)
    .eq('assessment_id', id)

  return json({
    assessment: {
      id: assessment.id,
      courseId: assessment.course_id,
      courseTitle: (assessment.courses as { title: string } | null)?.title ?? '',
      courseSlug: (assessment.courses as { slug: string } | null)?.slug ?? '',
      title: assessment.title,
      description: assessment.description,
      timeLimit: assessment.time_limit,
      passingScore: assessment.passing_score,
      retakeLimit: assessment.retake_limit,
      attemptCount: attemptCount ?? 0,
      // Strip correct answers from questions sent to client
      questions: (questions ?? []).map((q) => ({
        id: q.id,
        type: q.type,
        question: q.question,
        options: q.type === 'truefalse' ? ['True', 'False'] : q.options ?? [],
        explanation: null // revealed only after submit
      }))
    }
  })
}

export async function handleSubmitAssessment(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const id = url.pathname.split('/').filter(Boolean).at(-2) ?? ''
  if (!id) return errorResponse(422, 'Assessment id is required.')

  const { data: assessment } = await supabase
    .from('assessments')
    .select('id, course_id, passing_score, retake_limit')
    .eq('id', id)
    .single()
  if (!assessment) return errorResponse(404, 'Assessment not found.')

  // Verify enrollment
  const { data: enrollment } = await supabase
    .from('enrollments')
    .select('id')
    .eq('user_id', guard.profile.id)
    .eq('course_id', assessment.course_id)
    .maybeSingle()
  if (!enrollment) return errorResponse(403, 'You must be enrolled in this course.')

  // Check retake limit
  const { count: attemptCount } = await supabase
    .from('assessment_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', guard.profile.id)
    .eq('assessment_id', id)
  if ((attemptCount ?? 0) >= assessment.retake_limit) {
    return errorResponse(409, `You have used all ${assessment.retake_limit} attempt(s) for this assessment.`)
  }

  const body = await readBody(req)
  const answers = (typeof body.answers === 'object' && body.answers !== null)
    ? body.answers as Record<string, string | string[]>
    : {}

  // Fetch questions with correct answers (server side only)
  const { data: questions } = await supabase
    .from('assessment_questions')
    .select('*')
    .eq('assessment_id', id)
    .order('position')

  const rows = (questions ?? []) as QuestionRow[]
  let correct = 0
  const gradedAnswers: Record<string, { given: string | string[]; correct: string | string[] | null; isCorrect: boolean; explanation: string | null }> = {}

  for (const q of rows) {
    const given = answers[q.id] ?? ''
    const isCorrect = correctAnswer(q.type, q.answer, given)
    if (isCorrect) correct++
    gradedAnswers[q.id] = {
      given,
      correct: q.answer,
      isCorrect,
      explanation: q.explanation ?? null
    }
  }

  const gradableCount = rows.filter((q) => q.type !== 'essay').length
  const score = gradableCount > 0 ? Math.round((correct / gradableCount) * 100) : 0
  const passingScore = assessment.passing_score ?? 70
  if (!gradableCount) return errorResponse(422, 'No automatically gradable questions available.')
  const { data: attempt, error } = await supabase.rpc('record_attempt', {
    p_user: guard.profile.id, p_assessment: id, p_answers: answers, p_score: score
  })
  if (error || !attempt) return errorResponse(409, 'Cannot save attempt. Check enrollment and retake limit.')
  const passed = attempt.passed
  if (!passed && (attemptCount ?? 0) + 1 < assessment.retake_limit) {
    for (const grade of Object.values(gradedAnswers)) {
      grade.correct = null
      grade.explanation = null
    }
  }
  const certificateId = attempt.certificate_id ?? undefined
  const certificateIssued = !!certificateId

  return json({
    result: {
      attemptId: attempt.id,
      score,
      passed,
      correct,
      total: gradableCount,
      passingScore,
      attemptedAt: attempt.attempted_at,
      gradedAnswers,
      certificateIssued,
      certificateId
    }
  })
}
