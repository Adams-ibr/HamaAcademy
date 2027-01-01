import { mapCourse, mapEnrollment, type CourseRow, type EnrollmentRow } from './courses.ts'
import { errorResponse, failure, json, readBody, supabase } from './runtime.ts'
import { requireAdmin, requireUser } from './identity.ts'
import { pathId, uuid } from './users.ts'

const CANNOT_ENROLL = 'Cannot enroll directly. Check enrollment or use checkout for paid courses.'
const CANNOT_RECORD = 'Could not record progress. Check enrollment and lesson.'

// ---------------------------------------------------------------------------
// Enrollment / learning handlers
// ---------------------------------------------------------------------------

export async function loadEnrollmentCourses(rows: EnrollmentRow[]): Promise<Record<string, unknown>[]> {
  if (rows.length === 0) return []
  const ids = [...new Set(rows.map((r) => r.course_id))]
  const { data } = await supabase
    .from('courses')
    .select('*, categories(id,name), instructors:profiles!courses_instructor_id_fkey(id,name)')
    .in('id', ids)
  const courses = (data ?? []) as CourseRow[]
  const byId = new Map(courses.map((c) => [c.id, mapCourse(c)]))
  return rows.map((r) => byId.get(r.course_id) ?? {})
}

export async function handleMyEnrollments(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('enrollments')
    .select('*')
    .eq('user_id', guard.profile.id)
    .order('enrolled_at', { ascending: false })
  if (error) return failure(500, 'ENROLLMENTS_LOAD_FAILED', 'Failed to load enrollments.', error)

  const rows = (data ?? []) as EnrollmentRow[]
  const courses = await loadEnrollmentCourses(rows)
  return json({ enrollments: rows.map((r, i) => mapEnrollment(r, courses[i])) })
}

export async function handleEnroll(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const { courseId: requestedId } = await readBody(req)
  if (typeof requestedId !== 'string') return errorResponse(422, 'Course id is required.')
  const courseId = uuid(requestedId)
  if (!courseId) return errorResponse(409, CANNOT_ENROLL) // As for an unknown course.
  // No payment reference: the database permits only a zero-priced order.
  const { error } = await supabase.rpc('start_order', {
    p_user: guard.profile.id, p_courses: [courseId], p_reference: null
  })
  if (error) return errorResponse(409, CANNOT_ENROLL)
  const { data } = await supabase.from('enrollments').select('*').eq('course_id', courseId)
    .eq('user_id', guard.profile.id).single().throwOnError()
  const [course] = await loadEnrollmentCourses([data])
  return json({ enrollment: mapEnrollment(data, course) }, 201)
}

export async function handleUpdateEnrollment(req: Request) {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard
  const courseId = pathId(req)
  const { completedLessons = [], currentLessonId = null } = await readBody(req)
  if (!Array.isArray(completedLessons) || !completedLessons.every(v => typeof v === 'string')) {
    return errorResponse(422, 'Invalid lesson list.')
  }
  if (!courseId || (currentLessonId !== null && !uuid(currentLessonId))) return errorResponse(422, CANNOT_RECORD)
  const { data, error } = await supabase.rpc('record_progress', {
    p_user: guard.profile.id, p_course: courseId, p_done: completedLessons, p_current: currentLessonId
  })
  if (error || !data) return errorResponse(422, CANNOT_RECORD)
  const [course] = await loadEnrollmentCourses([data])
  return json({ enrollment: mapEnrollment(data, course) })
}

export async function handleMyCertificates(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('certificates')
    .select('*, courses(id, title, slug, thumbnail, subtitle)')
    .eq('user_id', guard.profile.id)
    .order('issued_at', { ascending: false })
  if (error) return failure(500, 'CERTIFICATES_LOAD_FAILED', 'Failed to load certificates.', error)

  const certificates = (data ?? []).map((c) => ({
    id: c.id,
    userId: c.user_id,
    courseId: c.course_id,
    instructorId: c.instructor_id,
    issuedAt: c.issued_at,
    completionDate: c.completion_date,
    verificationCode: c.verification_code,
    course: c.courses ? {
      id: c.courses.id,
      title: c.courses.title,
      slug: c.courses.slug,
      thumbnail: c.courses.thumbnail ?? undefined,
      subtitle: c.courses.subtitle ?? undefined
    } : undefined
  }))
  return json({ certificates })
}

export async function handleVerifyCertificate(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const idOrCode = url.pathname.split('/').filter(Boolean).at(-1) ?? ''
  if (!idOrCode) return errorResponse(422, 'Certificate id or code is required.')

  const select = '*, courses(id, title, slug, subtitle, has_certificate), profiles!certificates_user_id_fkey(id, name)'

  type CertificateDetails = Record<string, unknown> & {
    courses?: { id: string; title: string; slug: string; subtitle: string }
    profiles?: { id: string; name: string }
  }
  let data: CertificateDetails | null = null
  let error: { message: string } | null = null
  const { data: byCode, error: codeError } = await supabase
    .from('certificates')
    .select(select)
    .eq('verification_code', idOrCode)
    .maybeSingle()
  data = byCode as CertificateDetails | null
  error = codeError

  if (!data && !error && uuid(idOrCode)) {
    const { data: byId, error: idError } = await supabase
      .from('certificates')
      .select(select)
      .eq('id', idOrCode)
      .maybeSingle()
    data = byId as CertificateDetails | null
    error = idError
  }

  if (error) return failure(500, 'CERTIFICATE_VERIFY_FAILED', 'Failed to verify certificate.', error)
  if (!data) return errorResponse(404, 'No certificate matches that id or code.')

  return json({
    certificate: {
      id: data.id,
      userId: data.user_id,
      courseId: data.course_id,
      issuedAt: data.issued_at,
      completionDate: data.completion_date,
      verificationCode: data.verification_code
    },
    course: data.courses ? {
      id: data.courses.id,
      title: data.courses.title,
      slug: data.courses.slug,
      subtitle: data.courses.subtitle ?? undefined
    } : null,
    student: data.profiles ? { id: data.profiles.id, name: data.profiles.name } : null
  })
}

export async function handleAdminListEnrollments(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('enrollments')
    .select('*, courses(id, title, thumbnail), profiles!enrollments_user_id_fkey(id, name)')
    .order('enrolled_at', { ascending: false })
    .limit(100)
  if (error) return failure(500, 'ENROLLMENTS_LOAD_FAILED', 'Failed to load enrollments.', error)

  const enrollments = (data ?? []).map((e) => ({
    id: e.id,
    userId: e.user_id,
    studentName: e.profiles?.name ?? 'Student',
    courseId: e.course_id,
    courseTitle: e.courses?.title ?? '',
    courseThumbnail: e.courses?.thumbnail ?? undefined,
    enrolledAt: e.enrolled_at,
    progress: e.progress,
    status: e.status,
    pricePaid: Number(e.price_paid)
  }))
  return json({ enrollments })
}

export async function handleAdminListCertificates(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('certificates')
    .select('*, courses(id, title, thumbnail), profiles!certificates_user_id_fkey(id, name)')
    .order('issued_at', { ascending: false })
    .limit(100)
  if (error) return failure(500, 'CERTIFICATES_LOAD_FAILED', 'Failed to load certificates.', error)

  const certificates = (data ?? []).map((c) => ({
    id: c.id,
    userId: c.user_id,
    studentName: c.profiles?.name ?? 'Student',
    courseId: c.course_id,
    courseTitle: c.courses?.title ?? '',
    courseThumbnail: c.courses?.thumbnail ?? undefined,
    issuedAt: c.issued_at,
    completionDate: c.completion_date,
    verificationCode: c.verification_code
  }))
  return json({ certificates })
}
