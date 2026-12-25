import type { StudentEnrollment, StudentOrder } from './api/auth'

export type CheckoutOutcome =
  /** Paid (or free) and enrolled. */
  | { kind: 'completed'; order: StudentOrder; enrollments: StudentEnrollment[] }
  /** Send the buyer to Paystack. */
  | { kind: 'redirect'; url: string }
  /** The payment may still go through: keep the reference and never start another one. */
  | { kind: 'pending'; reference?: string; continueUrl?: string; retry?: boolean }
  /** The buyer left Paystack without paying. */
  | { kind: 'abandoned'; reference?: string; continueUrl?: string }
  /** The payment does not match the order, so support has to look at it. */
  | { kind: 'mismatch'; reference?: string }
  /** Not an order of this account. It may be paid from another one, so the reference is kept. */
  | { kind: 'notFound'; reference?: string }
  /** Definitely not paid: a new attempt is safe. */
  | { kind: 'failed' }
  | { kind: 'refunded' }
  /** Checkout did not start, for example because the course is already owned. */
  | { kind: 'rejected'; message?: string }

function paystackUrl(value: unknown): string | undefined {
  try {
    const url = new URL(String(value))
    return url.protocol === 'https:' && url.host === 'checkout.paystack.com' ? url.href : undefined
  } catch {
    return undefined
  }
}

/**
 * Turns a reply from POST /checkout, or from /checkout/verify when `verifying`
 * is the reference being checked, into what the page should do next.
 * Status 0 means there was no reply.
 */
export function checkoutOutcome(status: number, body: unknown, verifying?: string): CheckoutOutcome {
  const data = (body && typeof body === 'object' ? body : {}) as {
    code?: string; error?: string; reference?: string; authorizationUrl?: string
    order?: StudentOrder; enrollments?: StudentEnrollment[]
  }
  const reference = verifying ?? (typeof data.reference === 'string' && data.reference ? data.reference : undefined)
  const continueUrl = paystackUrl(data.authorizationUrl)
  const pending = { kind: 'pending', reference, continueUrl } as const

  switch (data.code) {
    case 'payment_pending':
    case 'payment_in_progress': return pending
    case 'payment_not_finalized': return { ...pending, retry: true }
    case 'payment_abandoned': return { kind: 'abandoned', reference, continueUrl }
    case 'payment_mismatch': return { kind: 'mismatch', reference }
    case 'payment_failed':
    case 'payment_reversed': return { kind: 'failed' }
    case 'order_refunded': return { kind: 'refunded' }
  }

  if (status >= 200 && status < 300) {
    // A success status alone proves nothing: only a completed order does.
    if (data.order?.status === 'completed') return { kind: 'completed', order: data.order, enrollments: data.enrollments ?? [] }
    if (!verifying && continueUrl) return { kind: 'redirect', url: continueUrl }
    return pending
  }

  if (!verifying) return { kind: 'rejected', message: data.error }
  // Without a code nothing here proves the payment failed.
  return status === 404 ? { kind: 'notFound', reference } : pending
}
