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

// Gross is everything collected, including orders refunded later. Net subtracts
// refunds from it once.
export function revenueTotals(orders: { total: number | string; status: string }[]) {
  let net = 0, refunds = 0, completed = 0, refunded = 0
  for (const order of orders) {
    const total = Number(order.total) || 0
    if (order.status === 'completed') { net += total; completed++ }
    else if (order.status === 'refunded') { refunds += total; refunded++ }
  }
  return { gross: net + refunds, net, refunds, completed, refunded }
}
