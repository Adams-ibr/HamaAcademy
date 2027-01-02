import { requireAdmin, requireUser } from './identity.ts'
import { SUPABASE_URL, corsHeaders, errorResponse, failure, json, readBody, supabase } from './runtime.ts'
import { authorCourseStatus, publicPreview } from './rules.ts'
import { likePattern, pathId, searchFilter, searchText, uuid } from './users.ts'
import { courseMediaMagicMatches, isAllowedCourseMedia, isCourseVideo, normalizeMediaMime } from './media.ts'

export async function handleCourseMediaUpload(req: Request, requestedId: string): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard
  if (!['admin', 'instructor'].includes(guard.profile.role)) return errorResponse(403, 'Only course authors can upload lesson media.')
  const courseId = uuid(requestedId)
  if (!courseId) return errorResponse(404, 'Course not found.')
  const { data: course } = await supabase.from('courses').select('id,instructor_id').eq('id', courseId).maybeSingle()
  if (!course) return errorResponse(404, 'Course not found.')
  if (guard.profile.role !== 'admin' && course.instructor_id !== guard.profile.id) return errorResponse(403, 'You cannot upload media to this course.')
  const form = await req.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return errorResponse(422, 'Choose a media file to upload.')
  const mime = normalizeMediaMime(file.type)
  if (!isAllowedCourseMedia(mime)) return errorResponse(415, 'Choose a valid image, PDF, or video file.')
  const limit = isCourseVideo(mime) ? 100 * 1024 * 1024 : 20 * 1024 * 1024
  if (file.size > limit) return errorResponse(413, isCourseVideo(mime) ? 'Videos must be 100 MB or smaller.' : 'Images and PDFs must be 20 MB or smaller.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!courseMediaMagicMatches(mime, bytes)) return errorResponse(422, 'File content does not match its declared type.')
  const { error: bucketError } = await supabase.storage.createBucket('course-media', {
    public: false,
    fileSizeLimit: '104857600',
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf',
      'video/mp4', 'video/webm', 'video/quicktime', 'video/ogg', 'video/x-matroska']
  })
  // The bucket already exists in production; proceed and let upload report a real storage problem.
  if (bucketError && !/already exists|resource already exists/i.test(bucketError.message)) {
    console.error('[MEDIA_BUCKET_ENSURE_FAILED]', bucketError.message)
  }
  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100) || 'upload'
  const path = `${courseId}/${guard.profile.id}/${crypto.randomUUID()}-${cleanName}`
  const { error } = await supabase.storage.from('course-media').upload(path, bytes, { contentType: mime, upsert: false })
  if (error) return failure(500, 'MEDIA_UPLOAD_FAILED', 'Upload failed.', error)
  // The bucket is private: return a link that opens in the editor now. Saving stores its permanent form.
  const { data: signed } = await supabase.storage.from('course-media').createSignedUrl(path, 3600)
  const url = signed?.signedUrl ?? `${SUPABASE_URL}/storage/v1/object/public/course-media/${path}`
  return json({ url, name: file.name, type: mime, size: file.size })
}

export async function handleCourseThumbnailUpload(req: Request, requestedId: string): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard
  if (!['admin', 'instructor'].includes(guard.profile.role)) return errorResponse(403, 'Only course authors can upload course thumbnails.')
  const courseId = uuid(requestedId)
  if (!courseId) return errorResponse(404, 'Course not found.')
  const { data: course } = await supabase.from('courses').select('id,instructor_id').eq('id', courseId).maybeSingle()
  if (!course) return errorResponse(404, 'Course not found.')
  if (guard.profile.role !== 'admin' && course.instructor_id !== guard.profile.id) return errorResponse(403, 'You cannot edit this course.')
  const form = await req.formData()
  const file = form.get('file')
  if (!(file instanceof File)) return errorResponse(422, 'Choose an image file to upload.')
  const mime = normalizeMediaMime(file.type)
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime)) return errorResponse(415, 'Choose a PNG, JPEG or WebP image.')
  if (file.size > 5 * 1024 * 1024) return errorResponse(413, 'Thumbnails must be 5 MB or smaller.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!courseMediaMagicMatches(mime, bytes)) return errorResponse(422, 'File content does not match its declared type.')
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
  const path = `${courseId}/${guard.profile.id}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from('course-thumbnails').upload(path, bytes, {
    contentType: mime === 'image/jpeg' ? 'image/jpeg' : mime,
    upsert: false
  })
  if (error) return failure(500, 'THUMBNAIL_UPLOAD_FAILED', 'Failed to upload course thumbnail.', error)
  const url = `${SUPABASE_URL}/storage/v1/object/public/course-thumbnails/${path}`
  return json({ url })
}

// ---------------------------------------------------------------------------
// Admin: courses
// ---------------------------------------------------------------------------

const COURSE_STATUSES = ['published', 'draft', 'pending', 'approved', 'archived']
const COURSE_LEVELS = ['Beginner', 'Intermediate', 'Advanced']

export interface CourseRow {
  id: string
  slug: string
  title: string
  subtitle: string | null
  description: string | null
  long_description: string | null
  category_id: string
  instructor_id: string
  thumbnail: string | null
  preview_video: string | null
  price: number
  discount_price: number | null
  rating: number
  review_count: number
  student_count: number
  duration: number
  level: string
  language: string
  last_updated: string
  has_certificate: boolean
  is_featured: boolean
  is_trending: boolean
  is_new: boolean
  status: string
  created_at: string
  categories?: { id: string; name: string } | null
  instructors?: { id: string; name: string } | null
}

export function mapCourse(c: CourseRow) {
  return {
    id: c.id,
    slug: c.slug,
    title: c.title,
    subtitle: c.subtitle ?? '',
    description: c.description ?? '',
    longDescription: c.long_description ?? '',
    categoryId: c.category_id,
    categoryName: c.categories?.name,
    instructorId: c.instructor_id,
    instructorName: c.instructors?.name,
    thumbnail: c.thumbnail ?? undefined,
    previewVideo: c.preview_video ?? undefined,
    price: Number(c.price),
    discountPrice: c.discount_price != null ? Number(c.discount_price) : undefined,
    rating: Number(c.rating),
    reviewCount: c.review_count,
    studentCount: c.student_count,
    duration: c.duration,
    level: c.level,
    language: c.language,
    lastUpdated: c.last_updated,
    hasCertificate: c.has_certificate,
    isFeatured: c.is_featured,
    isTrending: c.is_trending,
    isNew: c.is_new,
    status: c.status,
    createdAt: c.created_at
  }
}

const HOOKED: Record<string, string> = { 'ɓ': 'b', 'ɗ': 'd', 'ƙ': 'k', 'ƴ': 'y' } // Hausa; these do not decompose.

export function slugify(value: string): string {
  return (value ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[ɓɗƙƴ]/g, (c) => HOOKED[c])
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/** The slug asked for, or one from the title; a title in another script, such as Ajami, gets a random one. */
export function slugFor(kind: 'course' | 'category', requested: unknown, title: string): string {
  const slug = typeof requested === 'string' ? slugify(requested) : ''
  if (slug) return slug
  const fromTitle = slugify(title)
  return fromTitle.length > 1 && /[a-z]/.test(fromTitle) ? fromTitle : `${kind}-${crypto.randomUUID().slice(0, 8)}`
}

export interface EnrollmentRow {
  id: string
  user_id: string
  course_id: string
  enrolled_at: string
  progress: number
  status: string
  completed_lessons: string[]
  current_lesson_id: string | null
  certificate_issued: boolean
  certificate_id: string | null
  price_paid: number
}

export function mapEnrollment(e: EnrollmentRow, course?: Record<string, unknown>) {
  return {
    id: e.id,
    userId: e.user_id,
    courseId: e.course_id,
    enrolledAt: e.enrolled_at,
    progress: e.progress,
    status: e.status,
    completedLessons: e.completed_lessons ?? [],
    currentLessonId: e.current_lesson_id ?? undefined,
    certificateIssued: e.certificate_issued,
    certificateId: e.certificate_id ?? undefined,
    pricePaid: Number(e.price_paid),
    course: course ?? undefined
  }
}

export async function handleAdminListCourses(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const url = new URL(req.url)
  const search = searchText(url)
  const status = url.searchParams.get('status') ?? 'all'
  const category = url.searchParams.get('category') ?? 'all'
  const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1', 10) || 1)
  const perPage = Math.min(100, Math.max(1, parseInt(url.searchParams.get('perPage') ?? '25', 10) || 25))
  const offset = (page - 1) * perPage

  let query = supabase
    .from('courses')
    .select('*, categories(id,name), instructors:profiles!courses_instructor_id_fkey(id,name)', { count: 'exact' })
  if (search) query = query.or(searchFilter(['title', 'slug'], search))
  if (status !== 'all' && COURSE_STATUSES.includes(status)) query = query.eq('status', status)
  if (category !== 'all') query = query.eq('category_id', uuid(category) ?? NO_ID)

  const countOf = async (only?: string) => {
    const all = supabase.from('courses').select('id', { count: 'exact', head: true })
    return (await (only ? all.eq('status', only) : all).throwOnError()).count ?? 0
  }
  const [{ data, count, error }, all, published, pending, draft] = await Promise.all([
    query.order('created_at', { ascending: false }).range(offset, offset + perPage - 1),
    countOf(), countOf('published'), countOf('pending'), countOf('draft')
  ])

  if (error) return failure(500, 'COURSES_LOAD_FAILED', 'Failed to load courses.', error)

  const rows = await signCoursePreviews((data ?? []) as CourseRow[])
  const courses = rows.map(mapCourse)

  return json({ courses, total: count ?? rows.length, page, perPage, hasMore: (count ?? 0) > offset + rows.length,
    counts: { all, published, pending, draft } })
}

const NO_ID = '00000000-0000-0000-0000-000000000000' // matches no row
const INVALID_OWNER = 'Choose an active instructor or admin as the course owner.'
const ownerRefused = (error: { details?: string }) => error.details === 'INVALID_COURSE_OWNER' // courses_owner_is_author trigger

/** Whether an admin may give a course to this account: it must be able to sign in and edit it. */
async function validOwner(owner: string): Promise<boolean> {
  const id = uuid(owner)
  if (!id) return false
  const { data, error } = await supabase.from('profiles').select('id').eq('id', id)
    .in('role', ['instructor', 'admin']).eq('is_active', true).eq('email_confirmed', true).maybeSingle()
  if (error) throw error
  return !!data
}

export async function handleAdminCreateCourse(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const body = await readBody(req)
  const { title, categoryId, instructorId } = body as { title?: string; categoryId?: string; instructorId?: string }

  if (typeof title !== 'string' || !title.trim()) return errorResponse(422, 'Title is required.')
  if (typeof categoryId !== 'string' || !categoryId) return errorResponse(422, 'A category is required.')
  if (!uuid(categoryId)) return errorResponse(422, 'Category does not exist.')
  if (typeof instructorId !== 'string' || !instructorId) return errorResponse(422, 'An instructor is required.')
  if (!await validOwner(instructorId)) return errorResponse(422, INVALID_OWNER)

  const level = (body.level as string) ?? 'Beginner'
  if (!COURSE_LEVELS.includes(level)) return errorResponse(422, 'Level must be Beginner, Intermediate or Advanced.')
  const status = (body.status as string) ?? 'draft'
  if (!COURSE_STATUSES.includes(status)) return errorResponse(422, 'Invalid course status.')

  const baseSlug = slugFor('course', body.slug, title)
  let slug = baseSlug
  const { count } = await supabase.from('courses').select('id', { count: 'exact', head: true }).eq('slug', slug)
  if ((count ?? 0) > 0) slug = `${baseSlug}-${Date.now().toString(36)}`

  const { data, error } = await supabase.from('courses').insert({
    slug,
    title: title.trim(),
    subtitle: (body.subtitle as string) ?? '',
    description: (body.description as string) ?? '',
    long_description: (body.longDescription as string) ?? '',
    category_id: categoryId,
    instructor_id: instructorId,
    thumbnail: (body.thumbnail as string) ?? null,
    preview_video: typeof body.previewVideo === 'string' && body.previewVideo.trim() ? body.previewVideo.trim() : null,
    price: Number(body.price ?? 0),
    discount_price: body.discountPrice != null && body.discountPrice !== '' ? Number(body.discountPrice) : null,
    level,
    language: (body.language as string) ?? 'English',
    duration: Number(body.duration ?? 0),
    has_certificate: body.hasCertificate === true,
    is_featured: body.isFeatured === true,
    status
  }).select('*, categories(id,name), instructors:profiles!courses_instructor_id_fkey(id,name)').single()

  if (error) {
    if (ownerRefused(error)) return errorResponse(422, INVALID_OWNER)
    if (/violates foreign key constraint/i.test(error.message)) return errorResponse(422, 'Category or instructor does not exist.')
    if (/duplicate key/i.test(error.message)) return errorResponse(409, 'A course with this slug already exists.')
    return failure(500, 'COURSE_CREATE_FAILED', 'Failed to create course.', error)
  }

  return json({ course: mapCourse(data as CourseRow) }, 201)
}

export async function handleAdminUpdateCourse(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const id = pathId(req)
  if (!id) return errorResponse(404, 'Course not found.')

  const { data: existing } = await supabase.from('courses').select('id, instructor_id').eq('id', id).single()
  if (!existing) return errorResponse(404, 'Course not found.')

  const body = await readBody(req)
  const patch: Record<string, unknown> = {}

  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim()) return errorResponse(422, 'Title must be a non-empty string.')
    patch.title = body.title.trim()
  }
  if (body.subtitle !== undefined && typeof body.subtitle === 'string') patch.subtitle = body.subtitle
  if (body.description !== undefined && typeof body.description === 'string') patch.description = body.description
  if (body.longDescription !== undefined && typeof body.longDescription === 'string') patch.long_description = body.longDescription
  if (typeof body.categoryId === 'string' && body.categoryId) {
    if (!uuid(body.categoryId)) return errorResponse(422, 'Category does not exist.')
    patch.category_id = body.categoryId
  }
  if (typeof body.instructorId === 'string' && body.instructorId) {
    // Sending back the current owner is not a reassignment, even if that account is now suspended.
    if (body.instructorId.toLowerCase() !== existing.instructor_id && !await validOwner(body.instructorId)) {
      return errorResponse(422, INVALID_OWNER)
    }
    patch.instructor_id = body.instructorId
  }
  if (body.thumbnail !== undefined && typeof body.thumbnail === 'string') patch.thumbnail = body.thumbnail || null
  if (body.previewVideo !== undefined && typeof body.previewVideo === 'string') patch.preview_video = body.previewVideo.trim() || null
  if (body.price !== undefined) patch.price = Number(body.price)
  if (body.discountPrice !== undefined) patch.discount_price = body.discountPrice === null || body.discountPrice === '' ? null : Number(body.discountPrice)
  if (body.level !== undefined) {
    if (!COURSE_LEVELS.includes(body.level as string)) return errorResponse(422, 'Level must be Beginner, Intermediate or Advanced.')
    patch.level = body.level
  }
  if (body.language !== undefined && typeof body.language === 'string' && body.language.trim()) patch.language = body.language.trim()
  if (body.duration !== undefined) patch.duration = Number(body.duration)
  if (body.hasCertificate !== undefined && typeof body.hasCertificate === 'boolean') patch.has_certificate = body.hasCertificate
  if (body.isFeatured !== undefined && typeof body.isFeatured === 'boolean') patch.is_featured = body.isFeatured
  if (body.status !== undefined) {
    if (!COURSE_STATUSES.includes(body.status as string)) return errorResponse(422, 'Invalid course status.')
    patch.status = body.status
  }

  if (Object.keys(patch).length === 0) return errorResponse(422, 'No fields to update.')

  const { data, error } = await supabase.from('courses').update(patch)
    .eq('id', id)
    .select('*, categories(id,name), instructors:profiles!courses_instructor_id_fkey(id,name)')
    .single()
  if (error) {
    if (ownerRefused(error)) return errorResponse(422, INVALID_OWNER)
    if (/duplicate key/i.test(error.message)) return errorResponse(409, 'A course with this slug already exists.')
    return failure(500, 'COURSE_UPDATE_FAILED', 'Failed to update course.', error)
  }

  return json({ course: mapCourse(data as CourseRow) })
}

export async function handleAdminDeleteCourse(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const id = pathId(req)
  if (!id) return errorResponse(404, 'Course not found.')

  const { data: existing } = await supabase.from('courses').select('id').eq('id', id).single()
  if (!existing) return errorResponse(404, 'Course not found.')

  const { error } = await supabase.from('courses').delete().eq('id', id)
  if (error) {
    if (/assessment_attempts/i.test(error.message)) return errorResponse(409, 'Learners have attempted this course\'s assessments, so it cannot be deleted. Archive it instead.')
    if (/order_items/i.test(error.message)) return errorResponse(409, 'This course has orders, which may include free enrollments, so it cannot be deleted. Archive it instead.')
    if (/foreign key constraint/i.test(error.message)) return errorResponse(409, 'Other records depend on this course, so it cannot be deleted. Archive it instead.')
    return failure(500, 'COURSE_DELETE_FAILED', 'Failed to delete course.', error)
  }

  return new Response(null, { status: 204, headers: corsHeaders })
}

interface SectionRow {
  id: string
  course_id: string
  title: string
  position: number
}

interface LessonRow {
  id: string
  section_id: string
  title: string
  type: string
  duration: number
  content: string
  video_url: string | null
  resource_url: string | null
  position: number
}

interface ObjectiveRow {
  id: string
  course_id: string
  text: string
  position: number
}

interface RequirementRow {
  id: string
  course_id: string
  text: string
  position: number
}

interface FaqRow {
  id: string
  course_id: string
  question: string
  answer: string
}

interface AssessmentRow {
  id: string
  course_id: string
  title: string
  description: string
  time_limit: number
  passing_score: number
  retake_limit: number
}

export interface QuestionRow {
  id: string
  assessment_id: string
  type: string
  question: string
  options: string[] | null
  answer: string | null
  explanation: string | null
  position: number
}

// Lessons store canonical object URLs; sign only this course's files, for learners and
// authors. Links an author saves back are made canonical by canonical_lesson_media (SQL).
async function signMedia(courseId: string, lessons: LessonRow[]) {
  const prefix = `${SUPABASE_URL}/storage/v1/object/public/course-media/`
  const paths = new Set<string>()
  for (const lesson of lessons) {
    for (const field of [lesson.content, lesson.video_url, lesson.resource_url]) {
      for (const part of field?.split(prefix).slice(1) ?? []) {
        const path = part.match(/^[\w-]+\/[\w-]+\/[\w.-]*[\w-]/)?.[0]
        if (path?.startsWith(`${courseId}/`)) paths.add(path)
      }
    }
  }
  if (!paths.size) return
  const { data, error } = await supabase.storage.from('course-media').createSignedUrls([...paths], 3600)
  if (error) throw error
  for (const { path, signedUrl } of data) {
    if (!path || !signedUrl) continue
    for (const lesson of lessons) {
      lesson.content = lesson.content.replaceAll(prefix + path, () => signedUrl)
      if (lesson.video_url === prefix + path) lesson.video_url = signedUrl
      if (lesson.resource_url === prefix + path) lesson.resource_url = signedUrl
    }
  }
}

async function loadCourseContent(id: string, audience: 'author' | 'student' | 'public') {
  const { data: course } = await supabase.from('courses')
    .select('*, categories(id,name), instructors:profiles!courses_instructor_id_fkey(id,name)').eq('id', id).single()
  // Learners keep access to a course they are enrolled in after it is unpublished.
  if (!course || (audience === 'public' && course.status !== 'published')) return null

  const [sections, objectives, requirements, faqs, assessments] = await Promise.all([
    supabase.from('course_sections').select('*').eq('course_id', id).order('position'),
    supabase.from('course_objectives').select('*').eq('course_id', id).order('position'),
    supabase.from('course_requirements').select('*').eq('course_id', id).order('position'),
    supabase.from('course_faqs').select('*').eq('course_id', id).order('position').order('id'),
    audience === 'author' ? supabase.from('assessments').select('*').eq('course_id', id).order('position').order('id') : { data: [], error: null }
  ])

  if ([sections, objectives, requirements, faqs, assessments].some(r => r.error)) throw new Error('Incomplete course')
  const sectionRows = (sections.data ?? []) as SectionRow[]
  const lessonFields: string = audience === 'public' ? 'id,section_id,title,type,duration,position' : '*'
  const lessonRows = sectionRows.length ? (await supabase.from('lessons')
    .select(lessonFields)
    .in('section_id', sectionRows.map(s => s.id)).order('position').throwOnError()
    .overrideTypes<LessonRow[], { merge: false }>()).data : []
  if (audience === 'student') await signMedia(id, lessonRows)
  // An author can still edit (and has already saved) without working previews.
  if (audience === 'author') await signMedia(id, lessonRows).catch(e => console.error('[MEDIA_SIGN_FAILED]', e?.message))
  const assessmentRows = (assessments.data ?? []) as AssessmentRow[]
  const questionRows = assessmentRows.length ? (await supabase.from('assessment_questions').select('*')
    .in('assessment_id', assessmentRows.map(a => a.id)).order('position').throwOnError()).data as QuestionRow[] : []

  const previewVideo = await signCoursePreview(id, (course as CourseRow).preview_video)
  return {
    course: {
      ...mapCourse(course as CourseRow),
      previewVideo,
      // The course row is read before its parts, so a save in between makes this
      // revision too old (refused later), never too new.
      ...(audience === 'author' ? { revision: course.content_revision as number } : {}),
      objectives: (objectives.data ?? []).map((o: ObjectiveRow) => o.text),
      requirements: (requirements.data ?? []).map((r: RequirementRow) => r.text),
      sections: sectionRows.map((s) => ({
        id: s.id,
        title: s.title,
        lessons: (lessonRows ?? []).filter((l) => l.section_id === s.id).map((l) => ({
          id: l.id,
          title: l.title,
          type: l.type,
          duration: l.duration,
          content: l.content,
          videoUrl: l.video_url ?? undefined,
          resourceUrl: l.resource_url ?? undefined
        }))
      })),
      faqs: (faqs.data ?? []).map((f: FaqRow) => ({ q: f.question, a: f.answer })),
      assessments: assessmentRows.map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description,
        timeLimit: a.time_limit,
        passingScore: a.passing_score,
        retakeLimit: a.retake_limit,
        questions: (questionRows ?? []).filter((q) => q.assessment_id === a.id).map((q) => ({
          id: q.id,
          type: q.type,
          question: q.question,
          options: q.options ?? [],
          answer: q.answer ?? '',
          explanation: q.explanation ?? ''
        }))
      }))
    }
  }
}

export async function handleAdminGetCourseFull(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const id = pathId(req, -2)
  if (!id) return errorResponse(404, 'Course not found.')

  const content = await loadCourseContent(id, 'author')
  if (!content) return errorResponse(404, 'Course not found.')
  return json(content)
}

export async function handleGetCourseFull(req: Request): Promise<Response> {
  const id = pathId(req, -2)
  if (!id) return errorResponse(404, 'Course not found.')

  const guard = await requireUser(req)
  if (guard instanceof Response) return guard
  const { data: enrollment } = await supabase.from('enrollments').select('id')
    .eq('course_id', id).eq('user_id', guard.profile.id).maybeSingle()
  if (!enrollment && guard.profile.role !== 'admin') {
    const { data: owned } = await supabase.from('courses').select('id')
      .eq('id', id).eq('instructor_id', guard.profile.id).maybeSingle()
    if (!owned) return errorResponse(403, 'Enrollment required.')
  }
  const content = await loadCourseContent(id, 'student')
  if (!content) return errorResponse(404, 'Course not found.')
  return json(content)
}

/** Column and whether it ascends, for each `sort` of the catalogue. Newest first otherwise. */
const CATALOGUE_ORDER: Record<string, [string, boolean]> = {
  popular: ['student_count', false], rating: ['rating', false], new: ['is_new', false],
  'price-asc': ['effective_price', true], 'price-desc': ['effective_price', false]
}


const COURSE_MEDIA_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/course-media/`

function previewMediaPath(courseId: string, value: string | null | undefined): string | null {
  if (!value?.startsWith(COURSE_MEDIA_PREFIX)) return null
  const path = value.slice(COURSE_MEDIA_PREFIX.length).split('?')[0]
  return path.startsWith(`${courseId}/`) ? path : null
}

async function signCoursePreview(courseId: string, value: string | null | undefined): Promise<string | undefined> {
  if (!value) return undefined
  const path = previewMediaPath(courseId, value)
  if (!path) return value
  const { data } = await supabase.storage.from('course-media').createSignedUrl(path, 3600)
  return data?.signedUrl ?? value
}

async function signCoursePreviews(rows: CourseRow[]): Promise<CourseRow[]> {
  const paths = new Map<string, string>()
  for (const row of rows) {
    const path = previewMediaPath(row.id, row.preview_video)
    if (path) paths.set(path, path)
  }
  if (!paths.size) return rows
  const { data } = await supabase.storage.from('course-media').createSignedUrls([...paths.keys()], 3600)
  if (!data?.length) return rows
  const signed = new Map(data.map((item) => [item.path, item.signedUrl]))
  return rows.map((row) => {
    const path = previewMediaPath(row.id, row.preview_video)
    return path && signed.get(path) ? { ...row, preview_video: signed.get(path)! } : row
  })
}

export async function handleListCourses(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const slug = url.searchParams.get('slug')
  const category = url.searchParams.get('category') ?? 'all'
  const search = searchText(url)
  const featured = url.searchParams.get('featured') === 'true'
  const trending = url.searchParams.get('trending') === 'true'
  const limitParam = parseInt(url.searchParams.get('limit') ?? '100', 10)
  const limit = isNaN(limitParam) || limitParam < 1 ? 100 : Math.min(limitParam, 100)
  const offset = Math.min(1e6, Math.max(0, parseInt(url.searchParams.get('offset') ?? '0', 10) || 0))
  const none = { courses: [], total: 0, hasMore: false }

  if (slug) {
    const cleanSlug = slug.trim()
    // Use individual .eq() / .ilike() calls to avoid PostgREST .or() misparse of slugs with hyphens
    let courseData: CourseRow | null = null
    const { data: byExactSlug } = await supabase.from('courses').select('*').eq('slug', cleanSlug).maybeSingle()
    if (byExactSlug) {
      courseData = byExactSlug as CourseRow
    } else {
      const { data: byIlikeSlug } = await supabase.from('courses').select('*').ilike('slug', likePattern(cleanSlug)).maybeSingle()
      if (byIlikeSlug) {
        courseData = byIlikeSlug as CourseRow
      } else {
        const id = uuid(cleanSlug)
        const { data: byId } = id ? await supabase.from('courses').select('*').eq('id', id).maybeSingle() : { data: null }
        if (byId) courseData = byId as CourseRow
      }
    }
    if (courseData?.status !== 'published') return errorResponse(404, 'Course not found.')
    const content = await loadCourseContent(courseData.id, 'public')
    if (!content) return errorResponse(404, 'Course not found.')
    const { data: reviews } = await supabase.from('reviews')
      .select('id,userName:user_name,rating,text,date:created_at').eq('course_id', courseData.id)
      .order('created_at', { ascending: false }).throwOnError()
    return json({ course: { ...publicPreview(content.course), reviews } })
  }

  let query = supabase
    .from('courses')
    .select('*, categories(id,name), instructors:profiles!courses_instructor_id_fkey(id,name)', { count: 'exact' })
    .eq('status', 'published')
  if (category !== 'all') {
    const { data } = await supabase.from('categories').select('id').eq('slug', category).maybeSingle()
    if (!data) return json(none)
    query = query.eq('category_id', data.id)
  }
  const instructor = url.searchParams.get('instructor')
  if (instructor) query = query.eq('instructor_id', uuid(instructor) ?? NO_ID)
  const learningPath = url.searchParams.get('path')
  if (learningPath) {
    const { data } = await supabase.from('learning_path_courses').select('course_id').eq('path_id', uuid(learningPath) ?? NO_ID).throwOnError()
    if (!data.length) return json(none)
    query = query.in('id', data.map(c => c.course_id))
  }
  if (search) query = query.or(searchFilter(['title', 'subtitle', 'description'], search))
  if (featured) query = query.eq('is_featured', true)
  if (trending) query = query.eq('is_trending', true)

  const level = url.searchParams.get('level')
  if (level) {
    if (!COURSE_LEVELS.includes(level)) return json(none)
    query = query.eq('level', level)
  }
  const price = url.searchParams.get('price')
  if (price === 'free') query = query.eq('effective_price', 0)
  if (price === 'paid') query = query.gt('effective_price', 0)
  if (price === 'discount') query = query.gt('discount_price', 0)
  if (url.searchParams.get('certificate') === 'true') query = query.eq('has_certificate', true)
  const sort = url.searchParams.get('sort') ?? ''
  if (Object.hasOwn(CATALOGUE_ORDER, sort)) {
    const [column, ascending] = CATALOGUE_ORDER[sort]
    query = query.order(column, { ascending })
  }

  // The id makes the order complete, so that no course is on two pages or on none.
  const { data, count, error } = await query.order('created_at', { ascending: false }).order('id')
    .range(offset, offset + limit - 1)
  if (error?.code === 'PGRST103') return json({ courses: [], hasMore: false }) // offset is past the end
  if (error) return failure(500, 'COURSES_LOAD_FAILED', 'Failed to load courses.', error)
  const rows = await signCoursePreviews((data ?? []) as CourseRow[])
  return json({
    courses: rows.map((c) => mapCourse(c)),
    total: count ?? rows.length, hasMore: (count ?? 0) > offset + rows.length
  })
}

export async function handleMyCourses(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('courses')
    .select('*, categories(id,name), instructors:profiles!courses_instructor_id_fkey(id,name)')
    .eq('instructor_id', guard.profile.id)
    .order('created_at', { ascending: false })
  if (error) return failure(500, 'COURSES_LOAD_FAILED', 'Failed to load courses.', error)
  const rows = await signCoursePreviews((data ?? []) as CourseRow[])
  return json({ courses: rows.map((c) => mapCourse(c)) })
}

// Shared implementation used by both admin and instructor endpoints
async function saveCourseContent(req: Request, guard: { profile: { id: string; role: string } }): Promise<Response> {
  // Path may be /admin/courses/:id/content or /me/courses/:id/content
  const id = pathId(req, -2)
  if (!id) return errorResponse(404, 'Course not found.')

  const { data: existing } = await supabase.from('courses').select('id, instructor_id').eq('id', id).single()
  if (!existing) return errorResponse(404, 'Course not found.')

  // Admins can edit any course; instructors can only edit their own
  if (guard.profile.role !== 'admin' && existing.instructor_id !== guard.profile.id) {
    return errorResponse(403, 'You do not have permission to edit this course.')
  }

  const body = await readBody(req)

  const patch: Record<string, unknown> = { actor_is_admin: guard.profile.role === 'admin' }
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim()) return errorResponse(422, 'Title must be a non-empty string.')
    patch.title = body.title.trim()
  }
  if (body.subtitle !== undefined && typeof body.subtitle === 'string') patch.subtitle = body.subtitle
  if (body.description !== undefined && typeof body.description === 'string') patch.description = body.description
  if (body.longDescription !== undefined && typeof body.longDescription === 'string') patch.long_description = body.longDescription
  if (typeof body.categoryId === 'string' && body.categoryId) {
    if (!uuid(body.categoryId)) return errorResponse(422, 'Category does not exist.')
    patch.category_id = body.categoryId
  }
  if (body.level !== undefined) {
    if (!COURSE_LEVELS.includes(body.level as string)) return errorResponse(422, 'Level must be Beginner, Intermediate or Advanced.')
    patch.level = body.level
  }
  if (body.language !== undefined && typeof body.language === 'string' && body.language.trim()) patch.language = body.language.trim()
  if (body.thumbnail !== undefined && typeof body.thumbnail === 'string') patch.thumbnail = body.thumbnail || null
  if (body.previewVideo !== undefined && typeof body.previewVideo === 'string') patch.preview_video = body.previewVideo.trim() || null
  if (body.price !== undefined) patch.price = Number(body.price)
  if (body.discountPrice !== undefined) patch.discount_price = body.discountPrice === null || body.discountPrice === '' ? null : Number(body.discountPrice)
  if (body.hasCertificate !== undefined && typeof body.hasCertificate === 'boolean') patch.has_certificate = body.hasCertificate
  if (body.status !== undefined) {
    if (!COURSE_STATUSES.includes(body.status as string)) return errorResponse(422, 'Invalid course status.')
    // save_curriculum also keeps a live course live, using the row it has locked.
    patch.status = authorCourseStatus(guard.profile.role, body.status as string)
  }

  if (!['sections', 'assessments', 'objectives', 'requirements', 'faqs'].every(k => Array.isArray(body[k]))) {
    return errorResponse(422, 'A complete course draft is required.')
  }
  const sections = body.sections as { lessons: { duration: number }[] }[]
  if (sections.some(s => !Array.isArray(s?.lessons))) return errorResponse(422, 'Invalid section.')
  patch.duration = sections.flatMap(s => s.lessons).reduce((sum, l) => sum + Number(l.duration), 0)
  // Optional so older clients keep working; save_curriculum compares it.
  const revision = body.revision ?? undefined
  if (revision !== undefined && !Number.isInteger(revision)) return errorResponse(422, 'Invalid course revision.')
  const { error } = await supabase.rpc('save_curriculum', {
    p_id: id, p_actor: guard.profile.id, p_patch: patch, p_body: body
  })
  if (error?.code === 'PT409') return json({ error: 'This course changed since you loaded it. Reload it before saving again.', code: 'stale_course' }, 409)
  // 422, not 409: the editor reads 409 as a stale draft.
  if (error?.code === '23503') return errorResponse(422, 'Check course references. Assessments with attempts cannot be deleted.')
  if (error) return errorResponse(422, 'Could not save course. Check content and pricing.')
  const content = await loadCourseContent(id, 'author')
  // Report the revision this save produced (always the next one), not one that
  // includes someone else's save made since: that must still be refused later.
  if (content && revision !== undefined) content.course.revision = Number(revision) + 1
  return json(content)
}

export async function handleAdminSaveCourseContent(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard
  return saveCourseContent(req, guard)
}

export async function handleInstructorSaveCourseContent(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard
  if (guard.profile.role !== 'instructor' && guard.profile.role !== 'admin') {
    return errorResponse(403, 'Instructor access required.')
  }
  return saveCourseContent(req, guard)
}

export async function handleTeachingStatus(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard
  if (!['instructor', 'admin'].includes(guard.profile.role)) return errorResponse(403, 'Instructor required.')
  const { id: requestedId, status } = await readBody(req)
  if (typeof requestedId !== 'string' || (status !== 'draft' && status !== 'pending')) return errorResponse(422, 'Invalid status.')
  const id = uuid(requestedId)
  if (!id) return errorResponse(404, 'Course not found.')
  const { data: course } = await supabase.from('courses').select('status').eq('id', id)
    .eq('instructor_id', guard.profile.id).maybeSingle().throwOnError()
  if (!course) return errorResponse(404, 'Course not found.')

  const next = authorCourseStatus(guard.profile.role, status, course.status)
  // Matching the status just read keeps a concurrent admin decision intact.
  const { data: updated } = next === undefined ? { data: null } : await supabase.from('courses').update({ status: next })
    .eq('id', id).eq('status', course.status).select('id').maybeSingle().throwOnError()
  if (!updated) return errorResponse(409, 'This course has been approved or published. Ask an admin to unpublish it.')
  return handleMyCourses(req)
}

export async function handleInstructorCreateCourse(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard
  if (guard.profile.role !== 'instructor' && guard.profile.role !== 'admin') {
    return errorResponse(403, 'Instructor access required.')
  }

  const body = await readBody(req)
  const { title, categoryId } = body as { title?: string; categoryId?: string }

  if (typeof title !== 'string' || !title.trim()) return errorResponse(422, 'Title is required.')
  if (typeof categoryId !== 'string' || !categoryId) return errorResponse(422, 'A category is required.')
  if (!uuid(categoryId)) return errorResponse(422, 'Category does not exist.')

  const level = (body.level as string) ?? 'Beginner'
  if (!COURSE_LEVELS.includes(level)) return errorResponse(422, 'Level must be Beginner, Intermediate or Advanced.')
  const status = (body.status as string) ?? 'draft'
  if (!COURSE_STATUSES.includes(status)) return errorResponse(422, 'Invalid course status.')

  const baseSlug = slugFor('course', body.slug, title)
  let slug = baseSlug
  const { count } = await supabase.from('courses').select('id', { count: 'exact', head: true }).eq('slug', slug)
  if ((count ?? 0) > 0) slug = `${baseSlug}-${Date.now().toString(36)}`

  const { data, error } = await supabase.from('courses').insert({
    slug,
    title: title.trim(),
    subtitle: (body.subtitle as string) ?? '',
    description: (body.description as string) ?? '',
    long_description: (body.longDescription as string) ?? '',
    category_id: categoryId,
    instructor_id: guard.profile.id, // always the authenticated instructor
    thumbnail: (body.thumbnail as string) ?? null,
    preview_video: typeof body.previewVideo === 'string' && body.previewVideo.trim() ? body.previewVideo.trim() : null,
    price: Number(body.price ?? 0),
    discount_price: body.discountPrice != null && body.discountPrice !== '' ? Number(body.discountPrice) : null,
    level,
    language: (body.language as string) ?? 'English',
    duration: Number(body.duration ?? 0),
    has_certificate: body.hasCertificate === true,
    is_featured: false,
    status: authorCourseStatus(guard.profile.role, status)
  }).select('*, categories(id,name), instructors:profiles!courses_instructor_id_fkey(id,name)').single()

  if (error) {
    if (ownerRefused(error)) return errorResponse(422, INVALID_OWNER)
    if (/violates foreign key constraint/i.test(error.message)) return errorResponse(422, 'Category does not exist.')
    if (/duplicate key/i.test(error.message)) return errorResponse(409, 'A course with this slug already exists.')
    return failure(500, 'COURSE_CREATE_FAILED', 'Failed to create course.', error)
  }

  return json({ course: mapCourse(data as CourseRow) }, 201)
}
export async function handleInstructorGetCourseFull(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const id = pathId(req, -2)
  if (!id) return errorResponse(404, 'Course not found.')

  const { data: course } = await supabase.from('courses').select('id, instructor_id').eq('id', id).single()
  if (!course) return errorResponse(404, 'Course not found.')

  if (guard.profile.role !== 'admin' && course.instructor_id !== guard.profile.id) {
    return errorResponse(403, 'You do not have permission to view this course.')
  }

  const content = await loadCourseContent(id, 'author')
  if (!content) return errorResponse(404, 'Course not found.')
  return json(content)
}
