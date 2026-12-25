export type PaymentOutcome = 'success' | 'pending' | 'abandoned' | 'failed' | 'reversed'

// Paystack's transaction statuses. A transfer still being confirmed reports
// ongoing, pending, processing or queued. An unknown status counts as pending,
// so a buyer is never told a payment failed when it may have been taken.
export function paymentOutcome(status: unknown): PaymentOutcome {
  return status === 'success' || status === 'abandoned' || status === 'failed' || status === 'reversed' ? status : 'pending'
}

// Assumption: refunding a transaction twice fails with a message such as
// "Transaction has been fully reversed". Partial refunds and every other error
// must not match, because a match revokes access without a new refund.
export function alreadyRefunded(message: unknown): boolean {
  return typeof message === 'string' &&
    /^transaction has (already )?been (fully |already )?(reversed|refunded)\.?$/i.test(message.trim())
}

// Paystack's answer for a reference it has never seen, as opposed to an outage or
// a rejected key: nothing was, or can be, paid on it. Assumed wording and code.
export function unknownTransaction(data: { code?: unknown; message?: unknown } | null): boolean {
  return data?.code === 'transaction_not_found' ||
    (typeof data?.message === 'string' && /^transaction reference not found\.?$/i.test(data.message.trim()))
}

export type Unfinished = 'fulfill' | 'resume' | 'refuse' | 'supersede'

// What a pending order means for a new checkout. An order is given up only on
// Paystack's word; without an answer, money may be moving.
export function resolvePending(paystack: PaymentOutcome | 'unknown' | 'unreachable',
  order: { resumable: boolean; expired: boolean; preparing: boolean }): Unfinished {
  if (paystack === 'success') return 'fulfill'
  // Another request may be about to hand out this order's payment page.
  if (paystack === 'unreachable' || order.preparing) return 'refuse'
  // Reopening the same page for the same cart cannot charge twice.
  if (paystack === 'pending') return order.resumable ? 'resume' : 'refuse'
  if (paystack === 'abandoned' && order.resumable && !order.expired) return 'resume'
  return 'supersede'
}

type Sale = Pick<RefundState, 'status' | 'refunds_processed'> & { total: number | string }
const toKobo = (naira: number | string) => Math.round((Number(naira) || 0) * 100)

// What a completed order still brings in, after partial refunds, in naira. Refund
// events that add up to the full amount end an order. One that is completed anyway
// was put back by an admin, because the money was not returned, and counts in full.
export function netTotal(order: Sale): number {
  const total = toKobo(order.total), returned = toKobo(refundedAmount(order))
  return (returned < total ? total - returned : total) / 100
}

// Gross is everything collected, including orders refunded later. Net subtracts
// full and partial refunds from it once.
export function revenueTotals(orders: Sale[]) {
  let net = 0, refunds = 0, completed = 0, refunded = 0
  for (const order of orders) {
    const total = toKobo(order.total)
    if (order.status === 'completed') {
      const kept = toKobo(netTotal(order))
      net += kept
      refunds += total - kept
      completed++
    } else if (order.status === 'refunded') { refunds += total; refunded++ }
  }
  return { gross: (net + refunds) / 100, net: net / 100, refunds: refunds / 100, completed, refunded }
}

// First day of each of the last `count` months, oldest first.
export function lastMonths(now: Date, count: number): Date[] {
  return Array.from({ length: count }, (_, i) => new Date(now.getFullYear(), now.getMonth() - count + 1 + i, 1))
}

// What instructors earned on completed orders, at the share stored with each sale.
// Rounds each item to kobo, as teaching_report does, so the two agree. Partial refunds
// are not subtracted: nothing records which item, or whose share, they came from.
export function instructorPayouts(orders: { status: string; order_items: { price: number | string; share_percent: number | null }[] }[]) {
  let kobo = 0
  for (const order of orders) {
    if (order.status !== 'completed') continue
    for (const item of order.order_items) kobo += Math.round(Math.round(Number(item.price) * 100) * (item.share_percent ?? 0) / 100)
  }
  return kobo / 100
}

export interface PaystackEvent {
  event?: string
  data?: Record<string, unknown> | null
}

function paymentReference(data: PaystackEvent['data']): string | null {
  const nested = (data?.transaction as { reference?: unknown } | null | undefined)?.reference
  return [data?.transaction_reference, nested].find((value): value is string => typeof value === 'string' && !!value) ?? null
}

// A refund or dispute event we could not read: its name and field names, no values.
export function unreadableEvent({ event, data }: PaystackEvent) {
  if (typeof event !== 'string' || !/^(refund|charge\.dispute)\./.test(event)) return null
  return { event: 'webhook_unreadable', name: event.slice(0, 60), keys: Object.keys(data ?? {}) }
}

// Paystack's refund events. The amount is in kobo, sometimes sent as text.
export function refundEvent({ event, data }: PaystackEvent) {
  const status = /^refund\.(pending|processing|needs-attention|processed|failed)$/.exec(event ?? '')?.[1]
  const reference = paymentReference(data)
  if (!status || !data || !reference) return null
  const kobo = typeof data.amount === 'string' && data.amount.trim() ? Number(data.amount) : data.amount
  const usable = Number.isSafeInteger(kobo) && (kobo as number) > 0 && (data.currency ?? 'NGN') === 'NGN'
  return {
    p_reference: reference, p_status: status, p_kobo: usable ? kobo as number : null,
    p_refund_reference: data.refund_reference ? String(data.refund_reference) : null
  }
}

export function disputeEvent({ event, data }: PaystackEvent) {
  const kind = /^charge\.dispute\.(create|remind|resolve)$/.exec(event ?? '')?.[1]
  const reference = paymentReference(data)
  if (!kind || !reference) return null
  return {
    p_reference: reference, p_dispute: String(data?.id ?? ''), p_resolved: kind === 'resolve',
    p_resolution: typeof data?.resolution === 'string' ? data.resolution : null
  }
}

export interface RefundState {
  status: string
  refund_status?: string | null
  refund_status_at?: string | null
  refund_alert?: string | null
  refunds_processed?: Record<string, number> | null
  disputes?: Record<string, { status: string; resolution: string | null }> | null
  attention_resolved_at?: string | null
}

// Paystack settles refunds within about 10 business days.
export function refundOverdue(order: RefundState, now = Date.now()): boolean {
  return order.refund_status === 'pending' && !!order.refund_status_at && now - Date.parse(order.refund_status_at) > 14 * 86_400_000
}

// Something an admin must check in the Paystack dashboard, and has not yet.
export function needsAttention(order: RefundState, now = Date.now()): boolean {
  if (refundOverdue(order, now)) return true
  if (order.attention_resolved_at) return false
  return ['failed', 'partial', 'needs_attention'].includes(order.refund_status ?? '') || !!order.refund_alert ||
    Object.values(order.disputes ?? {}).some((d) => d.status === 'open' ||
      // The buyer won, or the outcome is unknown, and still has the courses.
      (d.resolution !== 'declined' && order.status === 'completed'))
}

// Money already returned by settled refunds, in naira.
export function refundedAmount(order: Pick<RefundState, 'refunds_processed'>): number {
  return Object.values(order.refunds_processed ?? {}).reduce((sum, kobo) => sum + Number(kobo), 0) / 100
}
