import { requireAdmin } from './identity.ts'
import { attemptState, settled } from './assessments.ts'
import { selectAll } from './paging.ts'
import { instructorPayouts, netTotal, revenueTotals } from './payment-rules.ts'
import { failure, json, relation } from './runtime.ts'

// ---------------------------------------------------------------------------
// Admin: reports
// ---------------------------------------------------------------------------

function monthlyBuckets(months: number): { m: string; start: Date; key: number; count?: number; revenue?: number }[] {
  const start = new Date()
  start.setDate(1)
  start.setHours(0, 0, 0, 0)
  start.setMonth(start.getMonth() - (months - 1))
  const buckets: { m: string; start: Date; key: number; count?: number; revenue?: number }[] = []
  for (let i = 0; i < months; i++) {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1)
    buckets.push({ m: d.toLocaleString('en-US', { month: 'short' }), start: d, key: d.getFullYear() * 12 + d.getMonth() })
  }
  return buckets
}

function bucketIndex(d: Date, buckets: { m: string; start: Date; key: number; count?: number; revenue?: number }[]): number {
  const key = d.getFullYear() * 12 + d.getMonth()
  return buckets.findIndex((b) => b.key === key)
}

export async function handleAdminReports(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const [profilesRes, coursesRes, ordersRes, certsRes, assessmentsRes, attemptsRes] = await Promise.all([
    selectAll<{ id: string; role: string; is_active: boolean; joined_at: string }>('profiles', 'id, role, is_active, joined_at'),
    selectAll<{ id: string; title: string; status: string; rating: number; review_count: number; student_count: number }>('courses', 'id, title, status, rating, review_count, student_count'),
    selectAll<{ id: string; total: number; status: string; created_at: string; refunds_processed: Record<string, number>; order_items: { price: number; share_percent: number | null }[] }>('orders', 'id, total, status, created_at, refunds_processed, order_items(price, share_percent)'),
    selectAll<{ id: string; issued_at: string }>('certificates', 'id, issued_at'),
    selectAll<{ id: string }>('assessments', 'id'),
    settled(() => selectAll<{ id: string; passed: boolean; status: string; deadline: string | null; needs_review: boolean }>('assessment_attempts', 'id, passed, status, deadline, needs_review'))
  ])
  if (profilesRes.error) return failure(500, 'REPORTS_LOAD_FAILED', 'Failed to load reports.', profilesRes.error)
  if (coursesRes.error) return failure(500, 'REPORTS_LOAD_FAILED', 'Failed to load reports.', coursesRes.error)
  if (ordersRes.error) return failure(500, 'REPORTS_LOAD_FAILED', 'Failed to load reports.', ordersRes.error)
  if (certsRes.error) return failure(500, 'REPORTS_LOAD_FAILED', 'Failed to load reports.', certsRes.error)
  if (assessmentsRes.error) return failure(500, 'REPORTS_LOAD_FAILED', 'Failed to load reports.', assessmentsRes.error)
  if (attemptsRes.error) return failure(500, 'REPORTS_LOAD_FAILED', 'Failed to load reports.', attemptsRes.error)

  const profiles = profilesRes.data
  const courses = coursesRes.data
  const orders = ordersRes.data
  const certificates = certsRes.data
  const attempts = (attemptsRes.data ?? []).filter((a) => attemptState(a) !== 'open')

  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

  const userBuckets = monthlyBuckets(6)
  const total = profiles.length
  const students = profiles.filter((p) => p.role === 'student').length
  const instructors = profiles.filter((p) => p.role === 'instructor').length
  const admins = profiles.filter((p) => p.role === 'admin').length
  const newThisMonth = profiles.filter((p) => new Date(p.joined_at) >= monthStart).length
  for (const p of profiles) {
    const i = bucketIndex(new Date(p.joined_at), userBuckets)
    if (i >= 0) userBuckets[i].count = (userBuckets[i].count ?? 0) + 1
  }

  const published = courses.filter((c) => c.status === 'published').length
  const pending = courses.filter((c) => c.status === 'pending').length
  const drafts = courses.filter((c) => c.status === 'draft').length
  const archived = courses.filter((c) => c.status === 'archived').length
  const avgRating = courses.length ? courses.reduce((a, c) => a + Number(c.rating), 0) / courses.length : 0
  const totalReviews = courses.reduce((a, c) => a + c.review_count, 0)
  const topCourses = [...courses].sort((a, b) => b.student_count - a.student_count).slice(0, 5).map((c) => ({
    id: c.id, title: c.title, studentCount: c.student_count, rating: Number(c.rating)
  }))

  const { gross, net, refunds, completed, refunded } = revenueTotals(orders)
  const avgOrderValue = completed ? Math.round((net / completed) * 100) / 100 : 0

  const certBuckets = monthlyBuckets(6)
  const certThisMonth = certificates.filter((c) => new Date(c.issued_at) >= monthStart).length
  for (const c of certificates) {
    const i = bucketIndex(new Date(c.issued_at), certBuckets)
    if (i >= 0) certBuckets[i].count = (certBuckets[i].count ?? 0) + 1
  }

  const passedAttempts = attempts.filter((a) => a.passed).length
  const marked = attempts.filter((a) => !a.needs_review).length
  const passRate = marked ? Math.round((passedAttempts / marked) * 100) : 0


  return json({
    users: {
      total, students, instructors, admins, newThisMonth,
      monthly: userBuckets.map((b) => ({ m: b.m, count: b.count ?? 0 }))
    },
    courses: { total: courses.length, published, pending, drafts, archived, avgRating: Math.round(avgRating * 10) / 10, totalReviews, top: topCourses },
    revenue: { gross, net, refunds, payouts: instructorPayouts(orders), orderCount: orders.length, completed, refunded, avgOrderValue },
    certificates: { total: certificates.length, thisMonth: certThisMonth, monthly: certBuckets.map((b) => ({ m: b.m, count: b.count ?? 0 })) },
    assessments: { totalAssessments: assessmentsRes.data.length, attempts: attempts.length, passed: passedAttempts, passRate }
  })
}

// ---------------------------------------------------------------------------
// Admin: analytics
// ---------------------------------------------------------------------------

export async function handleAdminAnalytics(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const [usersRes, enrRes, ordersRes, coursesRes, certsRes] = await Promise.all([
    selectAll<{ id: string; joined_at: string }>('profiles', 'id, joined_at'),
    selectAll<{ id: string; status: string; enrolled_at: string }>('enrollments', 'id, status, enrolled_at'),
    selectAll<{ id: string; total: number; status: string; created_at: string; refunds_processed: Record<string, number> }>('orders', 'id, total, status, created_at, refunds_processed'),
    selectAll<{
      id: string; status: string; category_id: string; student_count: number
      categories: { id: string; name: string } | { id: string; name: string }[] | null
    }>('courses', 'id, status, category_id, student_count, categories!courses_category_id_fkey(id, name)'),
    selectAll<{ id: string; issued_at: string }>('certificates', 'id, issued_at')
  ])
  if (usersRes.error) return failure(500, 'ANALYTICS_LOAD_FAILED', 'Failed to load analytics.', usersRes.error)
  if (enrRes.error) return failure(500, 'ANALYTICS_LOAD_FAILED', 'Failed to load analytics.', enrRes.error)
  if (ordersRes.error) return failure(500, 'ANALYTICS_LOAD_FAILED', 'Failed to load analytics.', ordersRes.error)
  if (coursesRes.error) return failure(500, 'ANALYTICS_LOAD_FAILED', 'Failed to load analytics.', coursesRes.error)
  if (certsRes.error) return failure(500, 'ANALYTICS_LOAD_FAILED', 'Failed to load analytics.', certsRes.error)

  const users = usersRes.data
  const enrollments = enrRes.data
  const orders = ordersRes.data
  const courses = coursesRes.data.map((c) => ({ ...c, categories: relation(c.categories) }))

  const userBuckets = monthlyBuckets(6)
  for (const u of users) {
    const i = bucketIndex(new Date(u.joined_at), userBuckets)
    if (i >= 0) userBuckets[i].count = (userBuckets[i].count ?? 0) + 1
  }

  const enrBuckets = monthlyBuckets(6)
  const active = enrollments.filter((e) => e.status === 'active').length
  const completed = enrollments.filter((e) => e.status === 'completed').length
  for (const e of enrollments) {
    const i = bucketIndex(new Date(e.enrolled_at), enrBuckets)
    if (i >= 0) enrBuckets[i].count = (enrBuckets[i].count ?? 0) + 1
  }

  const revBuckets = monthlyBuckets(6)
  const { gross, net, refunds } = revenueTotals(orders)
  for (const o of orders) {
    if (o.status !== 'completed') continue
    const i = bucketIndex(new Date(o.created_at), revBuckets)
    if (i >= 0) revBuckets[i].revenue = (revBuckets[i].revenue ?? 0) + netTotal(o)
  }

  const certBuckets = monthlyBuckets(6)
  for (const c of certsRes.data) {
    const i = bucketIndex(new Date(c.issued_at), certBuckets)
    if (i >= 0) certBuckets[i].count = (certBuckets[i].count ?? 0) + 1
  }

  const byCategory: { id: string; name: string; count: number; students: number }[] = []
  const catMap = new Map<string, { id: string; name: string; count: number; students: number }>()
  for (const c of courses) {
    const key = c.category_id
    if (!catMap.has(key)) {
      catMap.set(key, { id: key, name: c.categories?.name ?? 'Uncategorized', count: 0, students: 0 })
      byCategory.push(catMap.get(key)!)
    }
    const cat = catMap.get(key)!
    cat.count++
    cat.students += c.student_count
  }

  return json({
    users: { total: users.length, monthly: userBuckets.map((b) => ({ m: b.m, count: b.count ?? 0 })) },
    enrollments: { total: enrollments.length, active, completed, monthly: enrBuckets.map((b) => ({ m: b.m, count: b.count ?? 0 })) },
    revenue: { gross, net, refunds, monthly: revBuckets.map((b) => ({ m: b.m, revenue: Math.round(b.revenue ?? 0) })) },
    courses: { total: courses.length, published: courses.filter((c) => c.status === 'published').length, byCategory },
    certificates: { total: certsRes.data.length, monthly: certBuckets.map((b) => ({ m: b.m, count: b.count ?? 0 })) }
  })
}
