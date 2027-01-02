import { corsHeaders, errorResponse, json, requestCorsHeaders, supabase } from './runtime.ts'
import { learningRequest, learningRoute } from './learning.ts'
import { requireUser } from './identity.ts'
import {
  handleAdminCreateCourse,
  handleAdminDeleteCourse,
  handleAdminGetCourseFull,
  handleAdminListCourses,
  handleAdminSaveCourseContent,
  handleAdminUpdateCourse,
  handleCourseMediaUpload,
  handleCourseThumbnailUpload,
  handleGetCourseFull,
  handleInstructorCreateCourse,
  handleInstructorGetCourseFull,
  handleInstructorSaveCourseContent,
  handleListCourses,
  handleMyCourses,
  handleTeachingStatus
} from './courses.ts'
import {
  handleChangeEmail,
  handleChangePassword,
  handleDeleteAccount,
  handleForgotPassword,
  handleLogin,
  handleLogout,
  handleMe,
  handleMyPreferences,
  handleMySessions,
  handleProfile,
  handleRegister,
  handleResend,
  handleResetPassword,
  handleRevokeSessions,
  handleUpdateMyPreferences,
  handleUploadAvatar,
  handleVerifyEmail
} from './account.ts'
import {
  handleAdminCreateInstructor,
  handleAdminCreateUser,
  handleAdminDeleteInstructor,
  handleAdminDeleteUser,
  handleAdminListInstructors,
  handleAdminListInstructorsDetailed,
  handleAdminListUsers,
  handleAdminUpdateInstructor,
  handleAdminUpdateUser,
  handlePublicListInstructors
} from './users.ts'
import {
  handleAdminCreateCategory,
  handleAdminDeleteCategory,
  handleAdminListCategories,
  handleListCategories,
  handleAdminUpdateCategory
} from './categories.ts'
import {
  handleAdminListCertificates,
  handleAdminListEnrollments,
  handleEnroll,
  handleMyCertificates,
  handleMyEnrollments,
  handleUpdateEnrollment,
  handleVerifyCertificate
} from './enrollments.ts'
import {
  handleAdminListOrders,
  handleAdminPayments,
  handleAdminRefundOrder,
  handleAdminResolveRefund,
  handleCheckout,
  handleCheckoutVerify,
  handleMyOrders,
  handlePaystackWebhook
} from './payments.ts'
import {
  handleAdminCreateAnnouncement,
  handleAdminDeleteAnnouncement,
  handleAdminListAnnouncements,
  handleMarkNotificationsRead,
  handleMyAnnouncements,
  handleMyNotifications
} from './notifications.ts'
import { handleAdminGetSettings, handleAdminUpdateSettings, handlePublicSettings } from './settings.ts'
import { handleAdminAnalytics, handleAdminReports } from './reports.ts'
import {
  handleAdminAssessmentAttempts,
  handleGetAssessment,
  handleMyAssessments,
  handleSaveDraft,
  handleStartAssessment,
  handleSubmitAssessment
} from './assessments.ts'

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const PUBLIC_CACHE_TTL_MS = 30_000
const PUBLIC_CACHE_HEADER = 'public, max-age=30, s-maxage=60, stale-while-revalidate=120'
const publicCache = new Map<string, { body: string; at: number }>()
const publicCacheable = (method: string, path: string) =>
  method === 'GET' && ['/home', '/editorial', '/instructors', '/courses', '/courses/list', '/categories', '/settings'].includes(path)

function publicCacheHeaders(response: Response): Response {
  if (response.status === 200) response.headers.set('Cache-Control', PUBLIC_CACHE_HEADER)
  return response
}

async function editorialPayload(): Promise<{ plans: unknown; paths: unknown; testimonials: unknown; posts: unknown; totals: unknown }> {
  const [plans, paths, testimonials, posts, totals] = await Promise.all([
    supabase.from('plans').select('id,name,price,period,description,features,highlight:is_highlight').order('price').throwOnError(),
    supabase.from('learning_paths').select('id,title,description,career,level,courses:learning_path_courses(course_id)').throwOnError(),
    supabase.from('testimonials').select('id,name,role,company,text,rating').throwOnError(),
    supabase.from('blog_posts').select('id,slug,title,excerpt,category,author,authorTitle:author_title,date:published_at,readTime:read_time,thumbnail,content')
      .lte('published_at', new Date().toISOString()).order('published_at', { ascending: false }).throwOnError(),
    supabase.rpc('catalogue_totals').throwOnError()
  ])
  return { plans: plans.data, paths: paths.data, testimonials: testimonials.data, posts: posts.data, totals: totals.data }
}

async function route(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  const url = new URL(req.url)
  // Extract the route segment after the function name, regardless of prefix.
  // Accepts /functions/v1/auth/register, /auth/register, or /register.
  const pathname = url.pathname.replace(/\/+$/, '')
  const idx = pathname.lastIndexOf('/auth')
  const path = (idx >= 0 ? pathname.slice(idx + '/auth'.length) : pathname) || '/'
  const method = req.method.toUpperCase()
  const cacheKey = publicCacheable(method, path) ? `${path}?${url.search}` : null
  if (cacheKey) {
    const hit = publicCache.get(cacheKey)
    if (hit && Date.now() - hit.at < PUBLIC_CACHE_TTL_MS) {
      return new Response(hit.body, { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': PUBLIC_CACHE_HEADER } })
    }
    if (hit) publicCache.delete(cacheKey)
  }

  if (learningRoute(path)) {
    const guard = await requireUser(req)
    if (guard instanceof Response) return guard
    return learningRequest(supabase, path, req, guard.profile)
  }
  if (method === 'POST' && path === '/me/teaching/status') return handleTeachingStatus(req)
  if (method === 'GET' && path === '/editorial') return publicCacheHeaders(json(await editorialPayload()))
  if (method === 'GET' && path === '/home') {
    const base = new URL(req.url)
    const queryReq = (pathAndQuery: string) => new Request(new URL(pathAndQuery, base.origin), { headers: req.headers })
    const [editorial, categories, featured, trending, instructors, settings] = await Promise.all([
      editorialPayload(),
      handleListCategories().then(r => r.json()),
      handleListCourses(queryReq('/courses?featured=true&limit=4')).then(r => r.json()),
      handleListCourses(queryReq('/courses?trending=true&limit=4')).then(r => r.json()),
      handlePublicListInstructors(req).then(r => r.json()),
      handlePublicSettings(req).then(r => r.json())
    ])
    return publicCacheHeaders(json({
      editorial,
      categories: categories.categories ?? [],
      featured: featured.courses ?? [],
      trending: trending.courses ?? [],
      instructors: instructors.instructors ?? [],
      settings: settings.settings
    }))
  }

  let response: Response
  switch (`${method} ${path}`) {
    case 'POST /courses/media':
      response = await handleCourseMediaUpload(req, url.searchParams.get('courseId') ?? '')
      break
    case 'POST /courses/thumbnail':
      response = await handleCourseThumbnailUpload(req, url.searchParams.get('courseId') ?? '')
      break
    case 'POST /resend-confirmation':
      response = await handleResend(req)
      break
    case 'POST /register':
      response = await handleRegister(req)
      break
    case 'POST /login':
      response = await handleLogin(req)
      break
    case 'GET /me':
      response = await handleMe(req)
      break
    case 'POST /logout':
      response = await handleLogout(req)
      break
    case 'PATCH /profile':
      response = await handleProfile(req)
      break
    case 'POST /change-password':
      response = await handleChangePassword(req)
      break
    case 'GET /me/preferences':
      response = await handleMyPreferences(req)
      break
    case 'PUT /me/preferences':
      response = await handleUpdateMyPreferences(req)
      break
    case 'POST /me/email':
      response = await handleChangeEmail(req)
      break
    case 'POST /me/avatar':
      response = await handleUploadAvatar(req)
      break
    case 'GET /me/sessions':
      response = await handleMySessions(req)
      break
    case 'POST /me/sessions/revoke':
      response = await handleRevokeSessions(req)
      break
    case 'DELETE /account':
      response = await handleDeleteAccount(req)
      break
    case 'POST /forgot-password':
      response = await handleForgotPassword(req)
      break
    case 'POST /reset-password':
      response = await handleResetPassword(req)
      break
    case 'POST /verify-email':
      response = await handleVerifyEmail(req)
      break
    case 'GET /admin/users':
      response = await handleAdminListUsers(req)
      break
    case 'POST /admin/users':
      response = await handleAdminCreateUser(req)
      break
    case 'PATCH /admin/users':
    case 'PATCH /admin/users/remove':
      response = await handleAdminUpdateUser(req)
      break
    case 'DELETE /admin/users':
    case 'DELETE /admin/users/remove':
      response = await handleAdminDeleteUser(req)
      break
    case 'GET /admin/courses':
      response = await handleAdminListCourses(req)
      break
    case 'POST /admin/courses':
      response = await handleAdminCreateCourse(req)
      break
    case 'PATCH /admin/courses':
    case 'PATCH /admin/courses/remove':
      response = await handleAdminUpdateCourse(req)
      break
    case 'DELETE /admin/courses':
    case 'DELETE /admin/courses/remove':
      response = await handleAdminDeleteCourse(req)
      break
    case 'GET /admin/categories':
      response = await handleAdminListCategories(req)
      break
    case 'POST /admin/categories':
      response = await handleAdminCreateCategory(req)
      break
    case 'GET /admin/instructors':
      response = await handleAdminListInstructors(req)
      break
    case 'GET /admin/instructors/detailed':
      response = await handleAdminListInstructorsDetailed(req)
      break
    case 'POST /admin/instructors':
      response = await handleAdminCreateInstructor(req)
      break
    case 'GET /instructors':
      response = await handlePublicListInstructors(req)
      break
    case 'GET /me/enrollments':
      response = await handleMyEnrollments(req)
      break
    case 'POST /me/enrollments':
      response = await handleEnroll(req)
      break
    case 'GET /me/orders':
      response = await handleMyOrders(req)
      break
    case 'GET /me/certificates':
      response = await handleMyCertificates(req)
      break
    case 'POST /checkout':
      response = await handleCheckout(req)
      break
    case 'POST /checkout/verify':
      response = await handleCheckoutVerify(req)
      break
    case 'POST /webhook/paystack':
      response = await handlePaystackWebhook(req)
      break
    case 'GET /admin/enrollments':
      response = await handleAdminListEnrollments(req)
      break
    case 'GET /admin/certificates':
      response = await handleAdminListCertificates(req)
      break
    case 'GET /admin/orders':
      response = await handleAdminListOrders(req)
      break
    case 'GET /admin/payments':
      response = await handleAdminPayments(req)
      break
    case 'GET /admin/announcements':
      response = await handleAdminListAnnouncements(req)
      break
    case 'POST /admin/announcements':
      response = await handleAdminCreateAnnouncement(req)
      break
    case 'GET /me/announcements':
      response = await handleMyAnnouncements(req)
      break
    case 'GET /me/notifications':
      response = await handleMyNotifications(req)
      break
    case 'POST /me/notifications/read':
      response = await handleMarkNotificationsRead(req)
      break
    case 'GET /courses':
    case 'GET /courses/list':
      response = await handleListCourses(req)
      break
    case 'GET /me/courses':
      response = await handleMyCourses(req)
      break
    case 'GET /categories':
      response = await handleListCategories()
      break
    case 'GET /settings':
      response = await handlePublicSettings(req)
      break
    case 'GET /admin/reports':
      response = await handleAdminReports(req)
      break
    case 'GET /admin/analytics':
      response = await handleAdminAnalytics(req)
      break
    case 'GET /admin/assessment-attempts':
      response = await handleAdminAssessmentAttempts(req)
      break
    case 'GET /me/assessments':
      response = await handleMyAssessments(req)
      break
    case 'POST /me/courses':
      response = await handleInstructorCreateCourse(req)
      break
    case 'GET /admin/settings':
      response = await handleAdminGetSettings(req)
      break
    case 'PUT /admin/settings':
      response = await handleAdminUpdateSettings(req)
      break
    default:
      if (/^\/admin\/users\/[^/]+$/.test(path)) {
        if (method === 'PATCH') response = await handleAdminUpdateUser(req)
        else if (method === 'DELETE') response = await handleAdminDeleteUser(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/admin\/courses\/[^/]+\/full$/.test(path)) {
        if (method === 'GET') response = await handleAdminGetCourseFull(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/admin\/courses\/[^/]+\/content$/.test(path)) {
        if (method === 'PUT') response = await handleAdminSaveCourseContent(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/admin\/courses\/[^/]+$/.test(path)) {
        if (method === 'PATCH') response = await handleAdminUpdateCourse(req)
        else if (method === 'DELETE') response = await handleAdminDeleteCourse(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/me\/courses\/[^/]+\/full$/.test(path)) {
        if (method === 'GET') response = await handleInstructorGetCourseFull(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/me\/courses\/[^/]+\/content$/.test(path)) {
        if (method === 'PUT') response = await handleInstructorSaveCourseContent(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/courses\/[^/]+\/full$/.test(path)) {
        if (method === 'GET') response = await handleGetCourseFull(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/me\/enrollments\/[^/]+$/.test(path)) {
        if (method === 'PATCH') response = await handleUpdateEnrollment(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/me\/assessments\/[^/]+\/attempt$/.test(path)) {
        if (method === 'POST') response = await handleSubmitAssessment(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/me\/assessments\/[^/]+\/attempt\/draft$/.test(path)) {
        if (method === 'PUT') response = await handleSaveDraft(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/me\/assessments\/[^/]+\/start$/.test(path)) {
        if (method === 'POST') response = await handleStartAssessment(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/me\/assessments\/[^/]+$/.test(path)) {
        if (method === 'GET') response = await handleGetAssessment(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/admin\/instructors\/[^/]+$/.test(path)) {
        if (method === 'PATCH') response = await handleAdminUpdateInstructor(req)
        else if (method === 'DELETE') response = await handleAdminDeleteInstructor(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/admin\/categories\/[^/]+$/.test(path)) {
        if (method === 'PATCH') response = await handleAdminUpdateCategory(req)
        else if (method === 'DELETE') response = await handleAdminDeleteCategory(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/admin\/orders\/[^/]+\/refund\/resolve$/.test(path)) {
        if (method === 'POST') response = await handleAdminResolveRefund(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/admin\/orders\/[^/]+\/refund$/.test(path)) {
        if (method === 'POST') response = await handleAdminRefundOrder(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/admin\/announcements\/[^/]+$/.test(path)) {
        if (method === 'DELETE') response = await handleAdminDeleteAnnouncement(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else if (/^\/verify-certificate\/[^/]+$/.test(path)) {
        if (method === 'GET') response = await handleVerifyCertificate(req)
        else response = errorResponse(404, 'API endpoint not found.')
      } else {
        response = errorResponse(404, 'API endpoint not found.')
      }
  }

  if (cacheKey && response.status === 200) {
    const body = await response.clone().text()
    if (body.length <= 250_000) {
      publicCache.set(cacheKey, { body, at: Date.now() })
      if (publicCache.size > 80) publicCache.delete(publicCache.keys().next().value!)
    }
    publicCacheHeaders(response)
  }
  return response
}

export async function handleRequest(req: Request): Promise<Response> {
  const response = await route(req).catch((error) => {
    if (error instanceof Response) return error
    // Path only: query strings can carry personal data.
    console.error(`${req.method} ${new URL(req.url).pathname} failed:`, error)
    return errorResponse(500, 'Could not complete this request.')
  })
  requestCorsHeaders(req).forEach((value, key) => response.headers.set(key, value))
  if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'private, no-store')
  return response
}
