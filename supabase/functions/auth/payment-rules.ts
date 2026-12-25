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
