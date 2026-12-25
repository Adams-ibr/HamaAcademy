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
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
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
      if (!response.ok) throw new RequestError(response.status, data?.error || data?.message || `Request failed (${response.status})`)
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
