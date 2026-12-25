export class ApiError extends Error {
  status: number
  /** Seconds to wait before trying again, when the server says so. */
  retryAfter?: number
  /** The parsed reply, for callers that need more than the message. */
  body?: unknown

  constructor(status: number, message: string, retryAfter?: number, body?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.retryAfter = retryAfter
    this.body = body
  }
}

/** Reads a Retry-After header, which is either a number of seconds or a date. */
function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined
  const seconds = /^\d+$/.test(header.trim()) ? Number(header) : (Date.parse(header) - Date.now()) / 1000
  return seconds > 0 ? seconds : undefined
}

let onRejectedToken: ((token: string) => void) | undefined

/** Sets what happens when the server no longer accepts a session token. */
export function onUnauthorized(handler: (token: string) => void) {
  onRejectedToken = handler
}

export const API_BASE_URL = (import.meta.env?.VITE_API_URL ?? '').replace(/\/+$/, '')

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  token?: string | null
}

export function isPublicCatalogue(path: string) {
  return /^\/api\/auth\/(courses|categories|instructors|editorial)(?:\?|$)/.test(path)
}
const cache = new Map<string, { expires: number; result: Promise<unknown> }>()

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (options.method && options.method !== 'GET') {
    const data = await send<T>(path, options)
    cache.clear()
    return data
  }
  if (options.token || !isPublicCatalogue(path)) return send<T>(path, options)

  const cached = cache.get(path)
  if (cached && cached.expires > Date.now()) return cached.result as Promise<T>

  // Share pending requests too. A late failure must not evict a newer request.
  const result = send<T>(path, options).catch(error => {
    if (cache.get(path)?.result === result) cache.delete(path)
    throw error
  })
  cache.delete(path)
  if (cache.size >= 48) cache.delete(cache.keys().next().value!)
  cache.set(path, { expires: Date.now() + 30_000, result })
  return result
}

async function send<T>(path: string, options: RequestOptions): Promise<T> {
  const { method = 'GET', body, token } = options

  let res: Response
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    })
  } catch {
    throw new ApiError(0, 'Unable to reach the server. Check your connection and try again.')
  }

  if (res.status === 204) return undefined as T

  const text = await res.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      throw new ApiError(0, 'Unexpected response from the server. The API may not be configured or reachable.')
    }
  }

  if (!res.ok) {
    const message = extractErrorMessage(data) ?? (res.status === 404 || res.status === 405
      ? 'API endpoint not found. Check that VITE_API_URL points to your backend.'
      : `Request failed with status ${res.status}.`)
    // Without a token a 401 is a failed login, not an ended session.
    if (res.status === 401 && token) onRejectedToken?.(token)
    throw new ApiError(res.status, message, parseRetryAfter(res.headers.get('Retry-After')), data)
  }

  return (data ?? undefined) as T
}

function extractErrorMessage(data: unknown): string | undefined {
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>
    if (typeof record.error === 'string') return record.error
    if (typeof record.message === 'string') return record.message
    if (typeof record.detail === 'string') return record.detail
    if (Array.isArray(record.errors)) return 'Please review the submitted information and try again.'
  }
  return undefined
}
