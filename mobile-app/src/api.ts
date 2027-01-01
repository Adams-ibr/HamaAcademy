import { t, worded, type Wording } from './i18n.ts'

export const origin = (process.env.EXPO_PUBLIC_API_URL || 'https://www.hamaacademy.com').replace(/\/+$/, '')
export type User = { id: string; name: string; email: string; role: string }
export type Session = { user: User; token: string }
export type Course = {
  id: string; title: string; price: number; discountPrice?: number; thumbnail?: string; previewVideo?: string
  subtitle?: string; description?: string; categoryName?: string; instructorName?: string; level?: string
}
/** `total` and `hasMore` are missing from an older server, which sends everything it has at once. */
export type CoursePage = { courses: Course[]; total?: number; hasMore?: boolean }
export type Outline = Course & {
  objectives: string[]; requirements: string[]
  sections: { id: string; title: string; lessons: { id: string; title: string; type: string; duration: number }[] }[]
}
export type Lists = { cart: Course[]; wishlist: Course[] }
export type Enrollment = {
  courseId: string; course?: Course; progress: number; currentLessonId?: string; completedLessons: string[]
  certificateIssued?: boolean
}
export type Lesson = { id: string; title: string; type: string; duration?: number; content?: string; videoUrl?: string; resourceUrl?: string }
export type Client = <T>(path: string, body?: object, method?: string) => Promise<T>

export class RequestError extends Error {
  status: number
  /** What the server sent with the error: a `code`, and for payments a `reference` and `authorizationUrl`. */
  details: Record<string, unknown>
  /** The message in a form that follows a change of language. The server's own text stays as it came. */
  wording: Wording
  constructor(status: number, wording: Wording, details: Record<string, unknown> = {}) {
    super(worded(wording))
    this.wording = wording
    this.status = status
    this.details = details
  }
}

/** Retry-After is seconds or a date. Without one this is 0, and the server's own message is better. */
export function waitMinutes(retryAfter: string | null) {
  if (!retryAfter) return 0
  const seconds = /^\d+$/.test(retryAfter) ? Number(retryAfter) : (Date.parse(retryAfter) - Date.now()) / 1000
  return Number.isFinite(seconds) ? Math.max(1, Math.ceil(seconds / 60)) : 0
}

function parsedBody(raw: string, contentType: string | null): { ok: boolean; value: unknown } {
  if (!raw) return { ok: true, value: undefined }
  const looksJson = /\bjson\b/i.test(contentType ?? '') || /^[\[{]/.test(raw.trim())
  if (!looksJson) return { ok: false, value: undefined }
  try { return { ok: true, value: JSON.parse(raw) } } catch { return { ok: false, value: undefined } }
}

const serverMessage = (value: unknown) => {
  if (!value || typeof value !== 'object') return undefined
  const body = value as Record<string, unknown>
  if (typeof body.error === 'string' && body.error) return body.error
  return typeof body.message === 'string' && body.message ? body.message : undefined
}

const detailsOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

export function client(token?: string, expired?: () => void): Client {
  return async <T>(path: string, body?: object, method = body ? 'POST' : 'GET'): Promise<T> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 30000)
    try {
      const response = await fetch(`${origin}/api/auth/${path}`, {
        method, signal: controller.signal,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      })
      if (response.status === 401 && token) expired?.()
      const raw = await response.text()
      const parsed = parsedBody(raw, response.headers.get('content-type'))
      const data = parsed.ok ? parsed.value : undefined
      if (!response.ok) {
        const minutes = response.status === 429 ? waitMinutes(response.headers.get('Retry-After')) : 0
        throw new RequestError(response.status, minutes ? { key: 'network.rateLimited', params: { minutes } } :
          serverMessage(data) || { key: 'network.failed', params: { status: response.status } }, detailsOf(data))
      }
      if (!parsed.ok) throw new RequestError(response.status, { key: 'network.failed', params: { status: response.status } })
      return data as T
    } catch (error) {
      if (error instanceof RequestError) throw error
      throw new RequestError(0, { key: 'network.offline' })
    } finally {
      clearTimeout(timer)
    }
  }
}

export const price = (course: Course) => course.discountPrice ?? course.price
/** An amount of money. For a price use `money`, which calls zero free. */
export const naira = (value: number) => `₦${Number(value).toLocaleString('en-NG', { maximumFractionDigits: 0 })}`
export const money = (value: number) => value === 0 ? t('common.free') : naira(value)

/** An older server neither pages nor says so. It is asked for its whole list instead, or courses after the first page would be missing. */
export const pagedCatalogue = (api: Client): Client => async <T>(path: string, body?: object, method?: string) => {
  const page = await api<T>(path, body, method)
  const whole = path.replace(/([?&])limit=20&?/, '$1')
  return (page as CoursePage).hasMore === undefined && whole !== path ? api<T>(whole, body, method) : page
}

/** Adds a page to the courses on screen. One published meanwhile moves the pages along, so a course can come twice. */
export function joinPages(known: Course[], page: CoursePage) {
  const fresh = page.courses.filter(course => !known.some(other => other.id === course.id))
  return { courses: [...known, ...fresh], hasMore: !!page.hasMore && fresh.length > 0 }
}
export const checkoutHost = (url: string) => /^https:\/\/checkout\.paystack\.com\/[a-z0-9_-]+$/i.test(url)

/** Payment pages open only on Paystack, or on the local mock API that a debug build is pointed at. */
export const paymentPage = (url: string, api = origin) =>
  checkoutHost(url) || (api.startsWith('http://') && url.startsWith(`${api}/pay/`))

/** Paystack is finished with the student. This never means paid: only the server can say that. */
export function checkoutReturn(url: string, api = origin) {
  if (url === 'hamaacademy://checkout') return true
  try {
    const { protocol, host, origin: from, pathname, searchParams } = new URL(url)
    if (host === 'standard.paystack.co') return protocol === 'https:' && pathname === '/close'
    const known = new URL(api).origin === from || (protocol === 'https:' && /^(?:www\.)?hamaacademy\.com$/.test(host))
    return known && /^\/(?:mobile-)?checkout\/?$/.test(pathname) && !!(searchParams.get('reference') || searchParams.get('trxref'))
  } catch { return false }
}

export type Payment =
  | { kind: 'paid'; courseIds: string[] }
  | { kind: 'pay'; url: string; reference: string }
  /** Money may be on its way. Only checking again is safe. */
  | { kind: 'pending'; message?: string; reference?: string; url?: string }
  /** No payment arrived. The reference is kept, because a slow one still can. */
  | { kind: 'unpaid'; url?: string }
  /** An older server says only that it is not paid. It may still be on its way, so nothing here may lead to a second payment. */
  | { kind: 'unsure'; message: string }
  /** The server will never accept this payment. Only support can settle it. */
  | { kind: 'mismatch' }
  /** Settled without a purchase, so the reference can go. */
  | { kind: 'failed'; message: string }
  /** The server has not said anything about the payment. */
  | { kind: 'unknown'; message: string }

const text = (value: unknown) => typeof value === 'string' && value ? value : undefined
const ended = { payment_failed: 'pay.failed', payment_reversed: 'pay.reversed', order_refunded: 'pay.refunded' } as const

/** Reads an answer from checkout or checkout/verify. Only a completed order counts as paid, whatever the status code. */
export function paymentAnswer(data: unknown): Payment {
  const body = (data ?? {}) as { order?: { status?: string; items?: { courseId: string }[] }; enrollments?: { courseId: string }[]; code?: string } & Record<string, unknown>
  if (body.order?.status === 'completed') return { kind: 'paid', courseIds: (body.order.items ?? body.enrollments ?? []).map(item => item.courseId) }
  const url = text(body.authorizationUrl), reference = text(body.reference)
  if (url && reference) return paymentPage(url) ? { kind: 'pay', url, reference } :
    { kind: 'unknown', message: t('pay.badLink') }
  return { kind: 'pending', reference }
}

/** Newer servers explain a refusal with a code. Older ones answer 400 for every payment that is not successful. */
export function paymentRefusal(error: unknown): Payment {
  const { status, message, details = {} } = error as RequestError
  const code = text(details.code) ?? ''
  const link = text(details.authorizationUrl)
  const url = link && paymentPage(link) ? link : undefined
  if (Object.hasOwn(ended, code)) return { kind: 'failed', message: t(ended[code as keyof typeof ended]) }
  if (code === 'payment_in_progress') return { kind: 'pending', reference: text(details.reference), url, message: t('pay.inProgress') }
  if (code === 'payment_pending') return { kind: 'pending', reference: text(details.reference) }
  if (code === 'payment_not_finalized') return { kind: 'pending', message: t('pay.finalizing') }
  if (code === 'payment_mismatch') return { kind: 'mismatch' }
  if (code === 'payment_abandoned') return { kind: 'unpaid', url }
  if (status === 400 && !code) return { kind: 'unsure', message }
  return { kind: 'unknown', message }
}

/**
 * Runs one job at a time. A job that arrives meanwhile waits for its turn, and one more like it is dropped.
 * An optional job is dropped at once.
 */
export function inTurn() {
  let running: Promise<unknown> | undefined
  let waiting = false
  return async <T>(job: () => Promise<T>, optional = false): Promise<T | undefined> => {
    while (running) {
      if (optional || waiting) return
      waiting = true
      await running
      waiting = false
    }
    const current = job()
    running = current.catch(() => {})
    try { return await current } finally { running = undefined }
  }
}

/**
 * Asks the server about a payment, one question at a time. A quiet question runs while the payment page is open: it
 * changes nothing unless the order is paid, and is dropped when another one is running. A return from Paystack that
 * arrives during a quiet question waits for it, and is not lost.
 */
export function paymentChecks({ api, asking, answered, failed }: {
  api: Client
  asking: (path: string) => void
  answered: (answer: Payment) => Promise<void>
  failed: (message: string) => void
}) {
  const turn = inTurn()
  let settled = false
  return (path: 'checkout' | 'checkout/verify', body: () => object, quiet = false) => turn(async () => {
    if (settled) return
    if (!quiet) asking(path)
    try {
      const answer = await api(path, body()).then(paymentAnswer, paymentRefusal)
      settled = answer.kind === 'paid'
      if (!quiet || settled) await answered(answer)
      return answer.kind
    } catch (e) { if (!quiet) failed((e as Error).message) }
  }, quiet)
}

export const supportFallback = 'info@hamaacademy.com'
/** The address set by the academy, unless it could not be used in a mail link. */
export function supportAddress(data: unknown) {
  const email = (data as { settings?: { supportEmail?: unknown } } | undefined)?.settings?.supportEmail
  return typeof email === 'string' && /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(email.trim()) ? email.trim() : supportFallback
}
export const supportLink = (address: string, reference: string | null) =>
  `mailto:${address}?subject=${encodeURIComponent(t('pay.supportSubject', { reference: reference ?? '' }).trim())}`
