// In-memory stand-in for supabase/functions/auth, covering the routes the mobile app calls.
// Usage: node dev/mock-api.mjs   (see README.md)
import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { mockSections } from './mock-sections.mjs'
import { sampleCourses, uuid } from './sample-courses.mjs'

const port = Number(process.env.PORT ?? 8787)
const delay = Number(process.env.MOCK_DELAY_MS ?? 0)
// How the server answers before the checkout and rate-limit changes: a bare 400 for any unpaid order.
const legacy = process.env.MOCK_LEGACY === '1'
const transferTime = 20000
let progressDown = false
/** Set by /mock/fail: how every matching route answers. Status 0 leaves the app waiting. */
let outage

const users = [], enrollments = [], orders = [], attempts = [], certificates = [], saved = []
const sessions = new Map()

class HttpError extends Error {
  constructor(status, message, details = {}) { super(message); this.status = status; this.details = details }
}
const fail = (status, message, details) => { throw new HttpError(status, message, details) }

/** Ten tries per address in 15 minutes. Restart the mock to reset it. */
const tries = new Map()
function limit(action, email) {
  if (legacy) return
  const key = `${action}:${email.toLowerCase()}`
  const recent = (tries.get(key) ?? []).filter(at => at > Date.now() - 900000)
  if (recent.length >= 10) fail(429, 'Too many attempts.', { code: 'RATE_LIMITED', retryAfter: Math.ceil((recent[0] + 900000 - Date.now()) / 1000) })
  tries.set(key, [...recent, Date.now()])
}

function addUser({ id = randomUUID(), name, email, password, role = 'student', confirmed = false }) {
  const user = { id, name, email: email.toLowerCase(), password, role, confirmed, token: '', sentAt: 0, joinedAt: new Date().toISOString() }
  users.push(user)
  return user
}
addUser({ id: uuid('user:amina'), name: 'Amina Yusuf', email: 'student@hama.test', password: 'hama-test-1', confirmed: true })
addUser({ id: uuid('instructor:Aisha Bello'), name: 'Aisha Bello', email: 'instructor@hama.test', password: 'hama-test-1', role: 'instructor', confirmed: true })

function sendLink(user) {
  user.token = randomBytes(16).toString('hex')
  user.sentAt = Date.now()
  console.log(`Confirm ${user.email}: http://localhost:${port}/verify-email?token=${user.token}`)
}

const isEmail = v => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
const price = c => c.discountPrice ?? c.price
const lessonIds = c => c.sections.flatMap(section => section.lessons.map(lesson => lesson.id))
const findCourse = id => sampleCourses.find(c => c.id === id)
const enrolled = (user, courseId) => enrollments.find(e => e.userId === user.id && e.courseId === courseId)

// courses.ts mapCourse
const mapCourse = c => ({
  id: c.id, slug: c.slug, title: c.title, subtitle: c.subtitle, description: c.description, longDescription: '',
  categoryId: c.categoryId, categoryName: c.category, instructorId: c.instructorId, instructorName: c.instructor,
  thumbnail: c.thumbnail ?? undefined, price: c.price, discountPrice: c.discountPrice, rating: 0, reviewCount: 0, studentCount: 0,
  duration: c.duration, level: c.level, language: 'ha', lastUpdated: c.createdAt, hasCertificate: true,
  isFeatured: false, isTrending: false, isNew: false, status: 'published', createdAt: c.createdAt
})
// courses.ts loadCourseContent, and rules.ts publicPreview for the outline
const content = (c, full) => ({
  ...mapCourse(c), objectives: c.objectives, requirements: c.requirements, faqs: [],
  sections: c.sections.map(section => ({ id: section.id, title: section.title, lessons: section.lessons.map(l => ({
    id: l.id, title: l.title, type: l.type, duration: l.duration, ...(full ? { content: l.content, videoUrl: l.videoUrl, resourceUrl: l.resourceUrl } : {})
  })) })),
  ...(full ? { assessments: [] } : { reviews: [] })
})
const mapEnrollment = e => ({ ...e, course: mapCourse(findCourse(e.courseId)) })
const mapUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, skills: [], studentCount: 0, courseCount: 0, rating: 0, isActive: true, joinedAt: u.joinedAt })

function enroll(user, course) {
  const row = { id: randomUUID(), userId: user.id, courseId: course.id, enrolledAt: new Date().toISOString(), progress: 0, status: 'active',
    completedLessons: [], certificateIssued: false, pricePaid: price(course) }
  enrollments.unshift(row)
  // The remove_purchased_course trigger.
  const index = saved.findIndex(s => s.list === 'cart' && s.userId === user.id && s.courseId === course.id)
  if (index >= 0) saved.splice(index, 1)
  return row
}

/** record_progress: adds lessons, never removes them, and refuses ones outside the course. */
function recordProgress(user, courseId, done = [], current = null) {
  const course = findCourse(courseId)
  const row = course && enrolled(user, courseId)
  const known = course ? lessonIds(course) : []
  if (!row || !done.every(id => known.includes(id)) || (current !== null && !known.includes(current))) {
    fail(422, 'Could not record progress. Check enrollment and lesson.')
  }
  row.completedLessons = known.filter(id => row.completedLessons.includes(id) || done.includes(id))
  // A finished course stays finished when lessons are added to it.
  if (row.status !== 'completed') row.progress = Math.floor(100 * row.completedLessons.length / known.length)
  if (row.progress === 100) row.status = 'completed'
  row.currentLessonId = current ?? row.currentLessonId
  const passed = course.assessments.every(a => attempts.some(t => t.assessmentId === a.id && t.userId === user.id && (t.passed || t.needsReview)))
  if (row.status === 'completed' && passed && !row.certificateIssued) {
    const now = new Date().toISOString()
    const certificate = { id: randomUUID(), userId: user.id, courseId, instructorId: course.instructorId, issuedAt: now, completionDate: now,
      verificationCode: `CERT-${randomUUID().toUpperCase()}` }
    certificates.push(certificate)
    Object.assign(row, { certificateIssued: true, certificateId: certificate.id })
  }
  return row
}

/** start_order and fulfill_order */
function startOrder(user, ids, reference) {
  const courses = ids.map(findCourse)
  if (courses.some(c => !c || c.unpublished || enrolled(user, c.id))) return null
  const total = courses.reduce((sum, c) => sum + price(c), 0)
  if (total > 0 && !reference) return null
  const order = { id: randomUUID(), userId: user.id, total, status: 'pending', paymentMethod: total ? 'paystack' : 'free', createdAt: new Date().toISOString(),
    items: courses.map(c => ({ courseId: c.id, title: c.title, price: price(c) })), reference, answer: '', at: 0 }
  orders.unshift(order)
  if (!total) fulfil(user, order)
  return order
}
function fulfil(user, order) {
  order.items.forEach(item => { if (!enrolled(user, item.courseId)) enroll(user, findCourse(item.courseId)) })
  order.status = 'completed'
}
const mapOrder = ({ id, userId, total, status, paymentMethod, createdAt, items }) => ({ id, userId, total, status, paymentMethod, createdAt, items })
const completedOrder = (user, order) => ({ order: mapOrder(order),
  enrollments: order.items.map(item => enrolled(user, item.courseId)).filter(Boolean).map(mapEnrollment) })

const lists = user => Object.fromEntries(['cart', 'wishlist'].map(list => [list, saved.filter(row => row.list === list && row.userId === user.id).map(row => {
  const c = findCourse(row.courseId)
  return { id: c.id, slug: c.slug, title: c.title, thumbnail: c.thumbnail, price: c.price, discountPrice: c.discountPrice ?? null, level: c.level,
    instructorName: c.instructor, rating: 0, reviewCount: 0 }
})]))

function findAssessment(user, id) {
  const course = sampleCourses.find(c => c.assessments.some(a => a.id === id)) ?? fail(404, 'Assessment not found.')
  if (!enrolled(user, course.id)) fail(403, 'You must be enrolled in this course to take this assessment.')
  const item = course.assessments.find(a => a.id === id)
  const mine = attempts.filter(t => t.assessmentId === id && t.userId === user.id)
  // expire_attempts, with its 30 seconds for a slow network
  mine.forEach(t => {
    if (t.status !== 'open' || !t.deadline || t.deadline + 30000 >= Date.now()) return
    if (t.draft) submitAttempt(user, course, item, t, t.draft, true)
    else t.status = 'expired'
  })
  return { course, item, mine }
}
/** The end of record_attempt */
function submitAttempt(user, course, item, attempt, answers, fromDraft = false) {
  const right = item.questions.filter(q => q.type !== 'essay' && correct(q, answers[q.id])).length
  const total = item.questions.filter(q => q.type !== 'essay').length
  const score = total ? Math.round(100 * right / total) : 0
  const needsReview = !total && item.questions.some(q => String(answers[q.id] ?? '').trim())
  Object.assign(attempt, { status: 'submitted', score, needsReview, passed: !needsReview && score >= item.passingScore, at: new Date().toISOString() })
  const { certificateId, certificateIssued } = recordProgress(user, course.id)
  attempt.result = { attemptId: attempt.id, score, passed: attempt.passed, awaitingReview: needsReview, fromDraft, correct: right, total,
    passingScore: item.passingScore, attemptedAt: attempt.at, gradedAnswers: {}, certificateIssued, certificateId }
}
const running = mine => mine.find(t => t.status === 'open')
const askQuestions = item => item.questions.map(q => ({
  id: q.id, type: q.type, question: q.question, options: q.type === 'truefalse' ? ['True', 'False'] : q.options, explanation: null
}))
const mapAssessment = ({ course, item, mine }) => ({ id: item.id, courseId: course.id, courseTitle: course.title, courseSlug: course.slug,
  title: item.title, description: item.description, timeLimit: item.timeLimit, passingScore: item.passingScore, retakeLimit: item.retakeLimit, ...standing(mine) })
const timedOut = last => last && (last.status === 'expired' || last.result?.fromDraft) ?
  { score: last.status === 'expired' || last.needsReview ? null : last.score, scored: last.status !== 'expired' } : null
/** assessments.ts summary */
function standing(mine) {
  const open = running(mine), done = mine.filter(t => t !== open)
  const best = done.filter(t => !t.needsReview).sort((a, b) => b.score - a.score)[0], passed = done.some(t => t.passed)
  return { attemptCount: done.length, bestScore: best?.score ?? null, passed, awaitingReview: !passed && done.some(t => t.needsReview), lastAttemptAt: best?.at ?? null, timedOut: timedOut(done.at(-1)),
    attempt: open ? { id: open.id, startedAt: open.at, deadline: open.deadline && new Date(open.deadline).toISOString(),
      remainingSeconds: open.deadline && Math.max(0, Math.ceil((open.deadline - Date.now()) / 1000)) } : null }
}
/** rules.ts correctAnswer */
const correct = (q, given) => q.type === 'multi' ?
  Array.isArray(given) && [...given].sort().join('|') === q.answer.split('|').sort().join('|') :
  typeof given === 'string' && given.trim().toLowerCase() === q.answer.trim().toLowerCase()

const publicRoutes = {
  'GET /settings': () => [200, { settings: { platformName: 'Hama Academy', tagline: '', primaryColor: '#245C46', supportEmail: 'support@hama.test', defaultCurrency: 'NGN' } }],
  'POST /register': ({ body: { name, email, password } }) => {
    if (typeof name !== 'string' || !name.trim()) fail(422, 'Name is required.')
    if (!isEmail(email)) fail(422, 'A valid email is required.')
    if (typeof password !== 'string' || password.length < 8) fail(422, 'Password must be at least 8 characters.')
    limit('register', email)
    if (users.some(u => u.email === email.toLowerCase())) fail(409, 'An account with this email already exists.')
    const user = addUser({ name: name.trim(), email, password })
    if (/^noemail/i.test(email)) fail(503, 'Account created. Use Resend confirmation on the login page to retry email delivery.')
    sendLink(user)
    return [201, { user: mapUser(user), pendingConfirmation: true }]
  },
  'POST /resend-confirmation': ({ body: { email, password } }) => {
    if (!isEmail(email) || typeof password !== 'string') fail(422, 'Enter email and password.')
    limit('resend', email)
    const user = users.find(u => u.email === email.toLowerCase())
    if (!user || user.confirmed || user.password !== password) fail(400, 'Check your credentials or sign in if already verified.')
    if (Date.now() - user.sentAt >= 60000) sendLink(user)
    else if (legacy) fail(429, 'Wait one minute before resending.')
    return [200, { message: 'Confirmation email sent.' }]
  },
  'POST /login': ({ body: { email, password } }) => {
    if (!isEmail(email) || typeof password !== 'string' || !password) fail(422, 'Email and password are required.')
    limit('login', email)
    const user = users.find(u => u.email === email.toLowerCase()) ?? fail(401, 'Invalid email or password.')
    if (!user.confirmed) fail(403, 'Please confirm your email address before signing in.')
    if (user.password !== password) fail(401, 'Invalid email or password.')
    const token = randomBytes(32).toString('hex')
    sessions.set(token, user)
    return [200, { user: mapUser(user), token }]
  },
  'POST /logout': ({ token }) => { sessions.delete(token); return [204] },
  'POST /forgot-password': ({ body: { email } }) => {
    if (!isEmail(email)) fail(422, 'A valid email is required.')
    return [200, { message: 'If that email exists, a reset link has been sent.' }]
  },
  'GET /courses': ({ query }) => {
    const slug = query.get('slug')
    if (slug) {
      const course = sampleCourses.find(c => !c.unpublished && (c.slug === slug.trim().toLowerCase() || c.id === slug)) ?? fail(404, 'Course not found.')
      return [200, { course: content(course, false) }]
    }
    const search = (query.get('search') ?? '').trim().toLowerCase()
    const limit = Number(query.get('limit')) || 100, offset = Number(query.get('offset')) || 0
    const found = sampleCourses.filter(c => !c.unpublished && [c.title, c.subtitle, c.description].some(text => text.toLowerCase().includes(search)))
    return [200, { courses: found.slice(offset, offset + limit).map(mapCourse), total: found.length, hasMore: found.length > offset + limit }]
  }
}

const myRoutes = {
  'GET /me': ({ user }) => [200, { user: mapUser(user) }],
  'GET /me/enrollments': ({ user }) => [200, { enrollments: enrollments.filter(e => e.userId === user.id).map(mapEnrollment) }],
  'POST /me/enrollments': ({ user, body: { courseId } }) => {
    if (typeof courseId !== 'string') fail(422, 'Course id is required.')
    if (!startOrder(user, [courseId], null)) fail(409, 'Cannot enroll directly. Check enrollment or use checkout for paid courses.')
    return [201, { enrollment: mapEnrollment(enrolled(user, courseId)) }]
  },
  'POST /checkout': ({ user, body: { courseIds, mobile }, origin }) => {
    if (!Array.isArray(courseIds) || !courseIds.length || !courseIds.every(id => typeof id === 'string')) fail(422, 'Select at least one course.')
    const open = !legacy && orders.find(o => o.userId === user.id && o.status === 'pending' && !['decline', 'mismatch'].includes(o.answer) && o.items.some(i => courseIds.includes(i.courseId)))
    if (open?.answer) fail(409, 'A payment for this course is in progress.', { code: 'payment_in_progress', reference: open.reference })
    if (open && open.items.length === courseIds.length) return [200, { authorizationUrl: `${origin}/pay/${open.reference}`, reference: open.reference, resumed: true }]
    const reference = `HMA-${randomUUID().replaceAll('-', '').toUpperCase()}`
    const order = startOrder(user, courseIds, reference) ?? fail(409, 'Could not start checkout. Check enrollment, course availability and payment configuration.')
    if (order.status === 'completed') return [200, completedOrder(user, order)]
    order.callback = `${origin}/${mobile === true ? 'mobile-checkout' : 'checkout'}`
    return [201, { authorizationUrl: `${origin}/pay/${reference}`, reference }]
  },
  'POST /checkout/verify': ({ user, body: { reference }, origin }) => {
    if (typeof reference !== 'string' || !reference) fail(422, 'Payment reference required.')
    const order = orders.find(o => o.reference === reference && o.userId === user.id) ?? fail(404, 'Order not found.')
    if (order.status !== 'completed') {
      const arrived = order.answer === 'success' || (order.answer === 'transfer' && Date.now() - order.at > transferTime)
      if (!arrived && legacy) fail(400, 'Payment does not match this order.')
      if (!arrived && order.answer === 'transfer') return [202, { status: 'pending', code: 'payment_pending', reference }]
      if (order.answer === 'mismatch') fail(400, 'Payment does not match this order.', { code: 'payment_mismatch' })
      if (!arrived && order.answer === 'decline') fail(409, 'The payment failed.', { code: 'payment_failed' })
      if (!arrived) fail(409, 'The payment was not completed.', { code: 'payment_abandoned', authorizationUrl: `${origin}/pay/${reference}` })
      fulfil(user, order)
    }
    return [200, completedOrder(user, order)]
  },
  'GET /me/orders': ({ user }) => [200, { orders: orders.filter(o => o.userId === user.id).map(mapOrder) }],
  'GET /me/certificates': ({ user }) => [200, { certificates: certificates.filter(c => c.userId === user.id).map(c => {
    const { id, title, slug, thumbnail, subtitle } = findCourse(c.courseId)
    return { ...c, course: { id, title, slug, thumbnail: thumbnail ?? undefined, subtitle } }
  }) }],
  'GET /me/assessments': ({ user }) => [200, { assessments: sampleCourses.filter(c => enrolled(user, c.id)).flatMap(c => c.assessments).map(({ id }) => {
    return mapAssessment(findAssessment(user, id))
  }) }],
  'GET /me/lists': ({ user }) => [200, lists(user)],
  'POST /me/lists': ({ user, body: { list, courseId, add } }) => {
    if (typeof add !== 'boolean' || !courseId || !['cart', 'wishlist'].includes(list)) fail(422, 'Invalid list update')
    if (add && !findCourse(courseId)) fail(422, 'Course unavailable')
    if (add && list === 'cart' && enrolled(user, courseId)) fail(422, 'You are already enrolled')
    const index = saved.findIndex(s => s.list === list && s.userId === user.id && s.courseId === courseId)
    if (add && index < 0) saved.push({ list, userId: user.id, courseId })
    if (!add && index >= 0) saved.splice(index, 1)
    return [200, lists(user)]
  },
  'GET /me/courses': ({ user }) => [200, { courses: sampleCourses.filter(c => c.instructorId === user.id).map(mapCourse) }]
}
const sections = mockSections({ users, addUser, enroll, enrollments, enrolled, findCourse, mapCourse, sampleCourses, orders, fail })
Object.assign(myRoutes, sections.routes)

function api(request) {
  const { method, path, token, body } = request
  const key = `${method} ${path}`
  if (outage && path.includes(outage.path)) fail(outage.status, 'Could not complete this request.')
  if (publicRoutes[key]) return publicRoutes[key](request)
  const user = sessions.get(token) ?? fail(401, 'Not authenticated.')
  if (myRoutes[key]) return myRoutes[key]({ ...request, user })

  let match = /^GET \/courses\/([^/]+)\/full$/.exec(key)
  if (match) {
    if (!enrolled(user, match[1])) fail(403, 'Enrollment required.')
    return [200, { course: content(findCourse(match[1]), true) }]
  }
  match = /^PATCH \/me\/enrollments\/([^/]+)$/.exec(key)
  if (match) {
    if (progressDown) fail(500, 'Could not complete this request.')
    const { completedLessons = [], currentLessonId = null } = body
    if (!Array.isArray(completedLessons) || !completedLessons.every(v => typeof v === 'string')) fail(422, 'Invalid lesson list.')
    return [200, { enrollment: mapEnrollment(recordProgress(user, match[1], completedLessons, currentLessonId)) }]
  }
  match = /^GET \/me\/assessments\/([^/]+)$/.exec(key)
  if (match) {
    const found = findAssessment(user, match[1])
    return [200, { assessment: { ...mapAssessment(found), questionCount: found.item.questions.length, questions: askQuestions(found.item) } }]
  }
  match = /^POST \/me\/assessments\/([^/]+)\/start$/.exec(key)
  if (match) {
    const { item, mine } = findAssessment(user, match[1])
    if (body.attemptId) {
      const known = mine.find(t => t.id === body.attemptId) ?? fail(409, 'Start the assessment before you submit it.', { code: 'attempt_not_started' })
      if (known.status !== 'open') fail(409, 'This attempt is over.', { code: known.result && !known.result.fromDraft ? 'attempt_submitted' : 'attempt_expired', result: known.result })
    } else if (!running(mine)) {
      if (mine.length >= item.retakeLimit) fail(409, 'You have used all your attempts for this assessment.', { code: 'attempts_used' })
      attempts.push({ id: randomUUID(), assessmentId: item.id, userId: user.id, status: 'open', score: 0, passed: false, at: new Date().toISOString(),
        deadline: item.timeLimit > 0 ? Date.now() + item.timeLimit * 60000 : null })
    }
    const view = mapAssessment(findAssessment(user, match[1]))
    return [200, { assessment: { ...view, attempt: { ...view.attempt, answers: attempts.find(t => t.id === view.attempt.id).draft ?? {} },
      questionCount: item.questions.length, questions: askQuestions(item) } }]
  }
  match = /^PUT \/me\/assessments\/([^/]+)\/attempt\/draft$/.exec(key)
  if (match) {
    const open = running(findAssessment(user, match[1]).mine)
    if (!open || open.id !== body.attemptId) fail(409, 'This attempt has ended, so its answers can no longer be changed.', { code: 'attempt_ended' })
    open.draft = body.answers
    return [200, { ok: true }]
  }
  match = /^POST \/me\/assessments\/([^/]+)\/attempt$/.exec(key)
  if (match) {
    const { course, item, mine } = findAssessment(user, match[1])
    let attempt = body.attemptId ? mine.find(t => t.id === body.attemptId) ?? fail(409, 'Start the assessment before you submit it.', { code: 'attempt_not_started' }) : running(mine)
    if (attempt?.status === 'expired') fail(409, 'The time for this attempt is over, so it was not scored.', { code: 'attempt_expired' })
    if (attempt?.result) return [200, { result: attempt.result }]
    if (!attempt && mine.length >= item.retakeLimit) fail(409, 'You have used all your attempts for this assessment.', { code: 'attempts_used' })
    if (body.fromDraft && !(attempt?.draft && attempt.deadline && attempt.deadline <= Date.now())) fail(409, 'This attempt is still running.', { code: 'attempt_running' })
    if (!attempt) attempts.push(attempt = { id: randomUUID(), assessmentId: item.id, userId: user.id })
    submitAttempt(user, course, item, attempt, body.fromDraft ? attempt.draft : body.answers ?? {}, !!body.fromDraft)
    return [200, { result: attempt.result }]
  }
  return fail(404, 'API endpoint not found.')
}

const html = (title, body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font:16px system-ui;padding:24px;color:#233A2E}a{display:block;margin:12px 0;padding:14px;border-radius:12px;background:#245C46;color:#fff;text-align:center;text-decoration:none}a.no{background:#A23F38}input{width:100%;box-sizing:border-box;padding:12px;font-size:16px}</style>
<h1>${title}</h1>${body}`

/** A pretend Paystack page, the page it returns to, the confirmation link and the progress switch. */
function webPage(url) {
  const section = sections.page(url)
  if (section) return section
  const [, reference, answer] = /^\/pay\/(HMA-[0-9A-F]+)(?:\/(success|decline|transfer|mismatch))?$/.exec(url.pathname) ?? []
  const order = reference && orders.find(o => o.reference === reference)
  if (order && answer) {
    Object.assign(order, { answer, at: Date.now() })
    return [302, '', `${order.callback}?trxref=${reference}&reference=${reference}`]
  }
  if (order) return [200, html('Test payment', `<p>No real payment is made. Total: ₦${order.total.toLocaleString('en')}</p>
<label>Email<input type="email" placeholder="Any value"></label>
<label>Card number<input inputmode="numeric" placeholder="Any value"></label>
<a href="/pay/${reference}/success">Pay</a><a class="no" href="/pay/${reference}/decline">Decline the card</a>
<a href="/pay/${reference}/transfer">Bank transfer that arrives in 20 seconds</a>
<a class="no" href="/pay/${reference}/mismatch">Pay a different amount</a>`)]
  if (/^\/(?:mobile-)?checkout$/.test(url.pathname)) return [200, html('Return to Hama Academy', '<a href="hamaacademy://checkout">Open app</a>')]
  if (url.pathname === '/verify-email') {
    const user = users.find(u => u.token && u.token === url.searchParams.get('token'))
    if (!user) return [400, html('Invalid link', '')]
    Object.assign(user, { confirmed: true, token: '' })
    return [200, html('Email confirmed', '<p>Go back to the app and sign in.</p>')]
  }
  if (url.pathname === '/mock/progress') {
    progressDown = url.searchParams.get('fail') === '1'
    return [200, html(`Saving progress ${progressDown ? 'fails' : 'works'}`, '')]
  }
  if (url.pathname === '/mock/fail') {
    const status = url.searchParams.get('status')
    outage = status === null ? undefined : { status: Number(status), path: url.searchParams.get('path') ?? '' }
    return [200, html(outage ? `Requests to ${outage.path || 'everything'} answer ${outage.status || 'nothing'}` : 'The server works', '')]
  }
  if (url.pathname === '/mock/expire') {
    sessions.clear()
    return [200, html('Every sign-in has expired', '')]
  }
  if (url.pathname === '/mock/refund') {
    // A refund takes the enrollment away: the course answers 403, saving progress 422, and it leaves every list.
    const course = sampleCourses.find(c => c.slug === url.searchParams.get('slug'))
    if (!course) return [404, html('No such course', '')]
    for (let i = enrollments.length - 1; i >= 0; i--) if (enrollments[i].courseId === course.id) enrollments.splice(i, 1)
    orders.filter(o => o.status === 'completed' && o.items.some(item => item.courseId === course.id)).forEach(o => { o.status = 'refunded' })
    return [200, html(`${course.title} is refunded`, '')]
  }
  if (url.pathname === '/mock/unpublish') {
    // Students who already have the course keep it.
    const course = sampleCourses.find(c => c.slug === url.searchParams.get('slug'))
    if (course) course.unpublished = true
    return [course ? 200 : 404, html(course ? `${course.title} is unpublished` : 'No such course', '')]
  }
  return [404, html('Not found', '')]
}

const server = createServer(async (req, res) => {
  const origin = `http://${req.headers.host ?? `localhost:${port}`}`
  const url = new URL(req.url, origin)
  if (!url.pathname.startsWith('/api/auth/')) {
    const [status, body, location] = webPage(url)
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...(location ? { Location: location } : {}) })
    return res.end(body)
  }
  let raw = ''
  for await (const chunk of req) raw += chunk
  if (delay) await new Promise(resolve => setTimeout(resolve, delay))
  let status, payload
  try {
    let body = {}
    try { body = JSON.parse(raw) ?? {} } catch { /* readBody treats this as empty too. */ }
    await sections.before(req.method, url.pathname)
    ;[status, payload] = api({ method: req.method, path: url.pathname.slice('/api/auth'.length).replace(/\/+$/, ''), query: url.searchParams, body, origin,
      token: /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1] })
  } catch (error) {
    if (!(error instanceof HttpError)) console.error(error)
    status = error.status ?? 500
    payload = { error: error.message, ...error.details }
  }
  if (!status) return console.log(`--- ${req.method} ${url.pathname} is left waiting`)
  console.log(`${status} ${req.method} ${url.pathname}${url.search}`)
  res.writeHead(status, { 'Content-Type': 'application/json', ...(status === 429 && payload.retryAfter ? { 'Retry-After': String(payload.retryAfter) } : {}) })
  res.end(payload ? JSON.stringify(payload) : undefined)
})
// Only this computer, and the emulator on it, unless HOST says otherwise.
const host = process.env.HOST ?? '127.0.0.1'
server.listen(port, host, () => console.log(`Mock Hama API on http://localhost:${port} (Android emulator: http://10.0.2.2:${port})`))
