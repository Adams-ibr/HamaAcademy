export const origin = (process.env.EXPO_PUBLIC_API_URL || 'https://www.hamaacademy.com').replace(/\/+$/, '')
export type User = { id: string; name: string; email: string; role: string }
export type Session = { user: User; token: string }
export type Course = {
  id: string; title: string; price: number; discountPrice?: number; thumbnail?: string
  subtitle?: string; description?: string; categoryName?: string; instructorName?: string; level?: string
}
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
  constructor(status: number, message: string, details: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.details = details
  }
}

/** Retry-After is seconds or a date. Without one the server's own message is better. */
export function waitMessage(retryAfter: string | null) {
  if (!retryAfter) return ''
  const seconds = /^\d+$/.test(retryAfter) ? Number(retryAfter) : (Date.parse(retryAfter) - Date.now()) / 1000
  if (!Number.isFinite(seconds)) return ''
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
}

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
      const data = raw ? JSON.parse(raw) : undefined
      if (!response.ok) throw new RequestError(response.status, (response.status === 429 && waitMessage(response.headers.get('Retry-After'))) ||
        data?.error || data?.message || `Request failed (${response.status})`, data ?? {})
      return data as T
    } catch (error) {
      if (error instanceof RequestError) throw error
      throw new RequestError(0, 'Unable to reach Hama Academy. Check your connection and try again.')
    } finally {
      clearTimeout(timer)
    }
  }
}

export const price = (course: Course) => course.discountPrice ?? course.price
export const money = (value: number) => value === 0 ? 'Free' : `₦${Number(value).toLocaleString('en-NG')}`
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
  | { kind: 'pending'; message: string; reference?: string; url?: string }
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
const ended: Record<string, string> = {
  payment_failed: 'The payment did not go through. You have not been enrolled.',
  payment_reversed: 'The payment was reversed, so you have not been enrolled.',
  order_refunded: 'This order was refunded.'
}

/** Reads an answer from checkout or checkout/verify. Only a completed order counts as paid, whatever the status code. */
export function paymentAnswer(data: unknown): Payment {
  const body = (data ?? {}) as { order?: { status?: string; items?: { courseId: string }[] }; enrollments?: { courseId: string }[]; code?: string } & Record<string, unknown>
  if (body.order?.status === 'completed') return { kind: 'paid', courseIds: (body.order.items ?? body.enrollments ?? []).map(item => item.courseId) }
  const url = text(body.authorizationUrl), reference = text(body.reference)
  if (url && reference) return paymentPage(url) ? { kind: 'pay', url, reference } :
    { kind: 'unknown', message: 'The payment link was not valid. You have not been charged.' }
  return { kind: 'pending', reference, message: 'Your payment is not confirmed yet.' }
}

/** Newer servers explain a refusal with a code. Older ones answer 400 for every payment that is not successful. */
export function paymentRefusal(error: unknown): Payment {
  const { status, message, details = {} } = error as RequestError
  const code = text(details.code) ?? ''
  const link = text(details.authorizationUrl)
  const url = link && paymentPage(link) ? link : undefined
  if (Object.hasOwn(ended, code)) return { kind: 'failed', message: ended[code] }
  if (code === 'payment_in_progress') return { kind: 'pending', reference: text(details.reference), url, message: 'You already started a payment for this order.' }
  if (code === 'payment_pending') return { kind: 'pending', reference: text(details.reference), message: 'Your payment is not confirmed yet.' }
  if (code === 'payment_not_finalized') return { kind: 'pending', message: 'Your payment is still being added to your account.' }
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
