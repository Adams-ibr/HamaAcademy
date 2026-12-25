export function correctAnswer(type: string, key: string | null, given: unknown): boolean {
  if (!key?.trim() || type === 'essay') return false
  if (type === 'multi') {
    const expected = new Set(key.split('|'))
    return Array.isArray(given) && given.length === expected.size &&
      new Set(given).size === expected.size && given.every(index => expected.has(index))
  }
  return typeof given === 'string' && given.trim().toLowerCase() === key.trim().toLowerCase()
}

export interface Charge {
  status: string
  reference: string
  amount: number
  currency: string
}

export function matchesPayment(order: { payment_reference: string; total: number }, charge?: Charge) {
  return charge?.status === 'success' && charge.reference === order.payment_reference &&
    charge.currency === 'NGN' && charge.amount > 0 && charge.amount === Math.round(Number(order.total) * 100)
}

export function publicPreview(course: { sections: { id: string; title: string; lessons: {
  id: string; title: string; type: string; duration: number
}[] }[]; assessments: unknown[] }) {
  const { assessments: _private, sections, ...metadata } = course
  return {
    ...metadata,
    sections: sections.map(({ id, title, lessons }) => ({
      id, title, lessons: lessons.map(({ id, title, type, duration }) => ({ id, title, type, duration }))
    }))
  }
}

/**
 * Only admins publish. Returns the status to write, or undefined to leave the
 * stored one alone: a course an admin has published or approved is not moved by
 * its author's editor, whatever (possibly stale) status that sends.
 */
export function authorCourseStatus(role: string, requested: string, stored?: string): string | undefined {
  if (role === 'admin') return requested
  if (stored === 'published' || stored === 'approved') return undefined
  return requested === 'published' || requested === 'approved' ? 'pending' : requested
}

/**
 * Turn a forwarded address into a rate-limit bucket, or null if it is not one.
 * IPv6 is cut to its /64, since one subscriber controls all of it.
 */
export function ipBucket(raw: string): string | null {
  const ip = raw.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, '')
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip
  if (!/^[0-9a-f:]{2,39}$/.test(ip) || !ip.includes(':')) return null
  const [head, tail] = ip.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  if (groups.length !== 8) return null
  return groups.slice(0, 4).map(g => parseInt(g || '0', 16).toString(16)).join(':') + '::/64'
}
