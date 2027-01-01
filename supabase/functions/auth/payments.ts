import {
  PAYSTACK_API,
  PAYSTACK_PUBLIC_KEY,
  PAYSTACK_SECRET_KEY,
  corsOrigin,
  errorResponse,
  failure,
  json,
  readBody,
  supabase
} from './runtime.ts'
import { matchesPayment, type Charge } from './rules.ts'
import {
  alreadyRefunded, disputeEvent, instructorPayouts, lastMonths, needsAttention, paymentOutcome, refundEvent, refundOverdue,
  netTotal, refundedAmount, resolvePending, revenueTotals, unknownTransaction, unreadableEvent, type PaystackEvent, type RefundState
} from './payment-rules.ts'
import { selectAll } from './paging.ts'
import { loadEnrollmentCourses } from './enrollments.ts'
import { mapEnrollment } from './courses.ts'
import { requireAdmin, requireUser } from './identity.ts'
import { loadSettings } from './settings.ts'
import { pathId, uuid } from './users.ts'

const CANNOT_CHECK_OUT = 'Could not start checkout. Check enrollment, course availability and payment configuration.'

// ---------------------------------------------------------------------------
// Paystack helpers
// ---------------------------------------------------------------------------

function paystackReference(): string {
  return `HMA-${crypto.randomUUID().replace(/-/g, '').toUpperCase()}`
}

async function paystackInitialize(email: string, amountKobo: number, reference: string, callbackUrl: string, metadata: Record<string, unknown>) {
  try {
    const res = await fetch(`${PAYSTACK_API}/transaction/initialize`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        amount: Math.round(amountKobo),
        currency: 'NGN',
        reference,
        callback_url: callbackUrl,
        metadata
      })
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || !data?.status || !data?.data?.authorization_url) {
      // Rejected outright, rather than an outage that may have left a transaction behind.
      return { error: data?.message ?? 'Paystack could not initialize this payment.', rejected: res.status < 500 && data?.status === false }
    }
    return { data: data.data as { authorization_url: string; access_code: string; reference: string } }
  } catch {
    return { error: 'Could not reach Paystack. Please try again.' }
  }
}

async function paystackVerify(reference: string) {
  try {
    const res = await fetch(`${PAYSTACK_API}/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` }
    })
    const data = await res.json().catch(() => null)
    if (!res.ok || !data?.status) {
      return { error: data?.message ?? 'Paystack could not verify this payment.', unknown: unknownTransaction(data) }
    }
    return { data: data.data as Charge }
  } catch {
    return { error: 'Could not reach Paystack. Please try again.' }
  }
}

async function paystackSignatureValid(req: Request, rawBody: string): Promise<boolean> {
  const signature = req.headers.get('x-paystack-signature')
  if (!signature || !/^[0-9a-f]{128}$/.test(signature) || !PAYSTACK_SECRET_KEY) return false
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(PAYSTACK_SECRET_KEY),
      { name: 'HMAC', hash: 'SHA-512' },
      false,
      ['verify']
    )
    // Compares in constant time.
    return await crypto.subtle.verify('HMAC', key, Uint8Array.from(signature.match(/../g)!, (hex) => parseInt(hex, 16)),
      new TextEncoder().encode(rawBody))
  } catch {
    return false
  }
}

interface Order {
  id: string
  user_id: string
  status: string
  total: number
  payment_method: string
  payment_reference: string
  authorization_url: string | null
  duplicate_course_ids: string[]
  created_at: string
}

// Clients show `error`; `code` tells them which case it is.
function paymentError(status: number, code: string, error: string, extra: Record<string, unknown> = {}) {
  return json({ error, code, ...extra }, status)
}

// A completed order that paid for a course the buyer already had is owed a refund.
function needsRefund(order: { status: string; duplicate_course_ids?: string[] | null }) {
  return order.status === 'completed' && !!order.duplicate_course_ids?.length
}

async function fulfillPayment(order: Order, charge: Charge) {
  if (!matchesPayment(order, charge)) {
    console.error(`Order ${order.id}: payment ${charge.reference} of ${charge.amount} ${charge.currency} does not match total ${order.total}. Not completed.`)
    return paymentError(400, 'payment_mismatch', 'Payment does not match this order.')
  }
  if (order.status === 'refunded') return paymentError(409, 'order_refunded', 'This order has been refunded.')
  const { error } = await supabase.rpc('fulfill_order', {
    p_order: order.id, p_reference: charge.reference, p_kobo: charge.amount
  })
  if (!error) {
    const { data } = await supabase.from('orders').select('status, duplicate_course_ids').eq('id', order.id).maybeSingle()
    if (data && needsRefund(data)) {
      console.error(JSON.stringify({
        event: 'duplicate_charge', orderId: order.id, userId: order.user_id,
        reference: order.payment_reference, courseIds: data.duplicate_course_ids
      }))
    }
    return null
  }
  console.error(`Order ${order.id}: paid but not finalized:`, error)
  return paymentError(503, 'payment_not_finalized', 'Could not finalize payment. Please retry verification.')
}

// The buyer can still pay a superseded order from an open tab; fulfill_order
// honours that and flags any course they had already bought elsewhere.
async function supersede(orderId: string) {
  await supabase.from('orders').update({ status: 'failed' }).eq('id', orderId).eq('status', 'pending').throwOnError()
}

// Decide what an unfinished payment means for a new checkout. Returns null once
// it no longer stands in the way.
async function resolveUnfinished(detail: string, userId: string): Promise<Response | null> {
  const { orderId, resumable, expired } = JSON.parse(detail) as { orderId: string; resumable: boolean; expired: boolean }
  const { data } = await supabase.from('orders').select('*').eq('id', orderId).single().throwOnError()
  const order = data as Order
  if (order.status !== 'pending') return null
  const resume = order.authorization_url ? { authorizationUrl: order.authorization_url } : {}

  const { data: charge, unknown } = await paystackVerify(order.payment_reference)
  const preparing = !order.authorization_url && Date.now() - Date.parse(order.created_at) < 60_000
  switch (resolvePending(charge ? paymentOutcome(charge.status) : unknown ? 'unknown' : 'unreachable', { resumable, expired, preparing })) {
    case 'fulfill': {
      const refused = await fulfillPayment(order, charge!)
      return refused ?? (resumable ? completedOrder(order.id, userId) : null)
    }
    case 'resume':
      return json({ ...resume, reference: order.payment_reference, publicKey: PAYSTACK_PUBLIC_KEY || undefined, resumed: true })
    case 'refuse':
      return paymentError(409, 'payment_in_progress',
        'You have an unfinished payment for one of these courses. Complete it, or try again in a few minutes.',
        { reference: order.payment_reference, ...resume })
    case 'supersede':
      await supersede(order.id)
      return null
  }
}

async function completedOrder(id: string, userId: string) {
  const { data: order } = await supabase.from('orders').select('*, order_items(course_id,title,price)')
    .eq('id', id).eq('user_id', userId).eq('status', 'completed').single().throwOnError()
  const items = order.order_items.map((item: { course_id: string; title: string; price: number }) => ({
    courseId: item.course_id, title: item.title, price: Number(item.price)
  }))
  const { data: rows } = await supabase.from('enrollments').select('*').eq('user_id', userId)
    .in('course_id', items.map((item: { courseId: string }) => item.courseId)).throwOnError()
  const courses = await loadEnrollmentCourses(rows)
  return json({
    order: { id, userId, total: Number(order.total), status: order.status, paymentMethod: order.payment_method, createdAt: order.created_at, items,
      needsRefund: needsRefund(order) },
    enrollments: rows.map((r, i) => mapEnrollment(r, courses[i]))
  })
}

export async function handleCheckout(req: Request) {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard
  const { courseIds, mobile } = await readBody(req)
  if (!Array.isArray(courseIds) || !courseIds.length || !courseIds.every(id => typeof id === 'string')) {
    return errorResponse(422, 'Select at least one course.')
  }
  if (!courseIds.every(uuid)) return errorResponse(409, CANNOT_CHECK_OUT) // As for an unknown course.
  const reference = paystackReference()
  const start = () => supabase.rpc('start_order', {
    p_user: guard.profile.id, p_courses: courseIds, p_reference: PAYSTACK_SECRET_KEY ? reference : null
  })
  let { data: order, error } = await start()
  // Each pass settles or clears one unfinished order. Earlier versions left one
  // behind for every attempt, so there can be several.
  for (let pass = 0; pass < 10 && error?.code === 'PT409'; pass++) {
    const answer = await resolveUnfinished(error.details, guard.profile.id)
    if (answer) return answer
    ;({ data: order, error } = await start())
  }
  if (error?.code === 'PT409') return paymentError(409, 'payment_in_progress', 'You have several unfinished payments for these courses. Try again.')
  if (error || !order) return errorResponse(409, CANNOT_CHECK_OUT)
  if (order.status === 'completed') return completedOrder(order.id, guard.profile.id)
  const init = await paystackInitialize(guard.profile.email, Number(order.total) * 100, reference,
    `${corsOrigin(req)}/${mobile === true ? 'mobile-checkout' : 'checkout'}`, { user_id: guard.profile.id, course_ids: courseIds })
  if ('error' in init) {
    // Rejected: nothing to pay, so let the buyer retry at once. After a timeout
    // Paystack may hold the transaction; the next checkout asks it.
    if (init.rejected) await supersede(order.id)
    return errorResponse(502, init.error)
  }
  await supabase.from('orders').update({ authorization_url: init.data.authorization_url }).eq('id', order.id).throwOnError()
  return json({ authorizationUrl: init.data.authorization_url, reference, publicKey: PAYSTACK_PUBLIC_KEY || undefined }, 201)
}

export async function handleCheckoutVerify(req: Request) {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard
  const { reference } = await readBody(req)
  if (typeof reference !== 'string' || !reference) return errorResponse(422, 'Payment reference required.')
  const { data: order } = await supabase.from('orders').select('*').eq('payment_reference', reference)
    .eq('user_id', guard.profile.id).maybeSingle().throwOnError()
  if (!order) return errorResponse(404, 'Order not found.')
  if (order.status === 'refunded') return paymentError(409, 'order_refunded', 'This order has been refunded.')
  if (order.status !== 'completed') {
    const verified = await paystackVerify(reference)
    if ('error' in verified) return errorResponse(502, verified.error)
    const outcome = paymentOutcome(verified.data.status)
    if (outcome === 'pending') {
      // The empty order keeps older clients on their "not confirmed yet" path.
      return json({
        status: 'pending', code: 'payment_pending', reference,
        message: 'Your payment is still being confirmed. This can take a few minutes.',
        order: {
          id: order.id, userId: order.user_id, total: Number(order.total), status: 'pending',
          paymentMethod: order.payment_method, createdAt: order.created_at, items: []
        },
        enrollments: []
      }, 202)
    }
    // The order stays open for both: Paystack may still accept a payment on the
    // same page, and the webhook then completes it.
    if (outcome === 'abandoned') return paymentError(409, 'payment_abandoned', 'Payment was not completed.',
      { status: 'abandoned', reference, authorizationUrl: (order.status === 'pending' && order.authorization_url) || undefined })
    if (outcome === 'failed') return paymentError(409, 'payment_failed', 'Payment was declined. You have not been enrolled.', { status: 'failed', reference })
    if (outcome === 'reversed') return paymentError(409, 'payment_reversed', 'This payment was reversed.', { status: 'reversed', reference })
    const refused = await fulfillPayment(order, verified.data)
    if (refused) return refused
  }
  return completedOrder(order.id, guard.profile.id)
}

// One line for each change that an admin may have to act on.
function logEvent(kind: 'refund' | 'dispute', event: { p_reference: string; p_refund_reference?: string | null; p_resolution?: string | null },
  result: { orderId: string; userId: string; outcome: string } | null) {
  if (!result) return console.error(JSON.stringify({ event: `${kind}_unknown_payment`, reference: event.p_reference }))
  if (['ignored', 'pending', 'processed', 'revoked'].includes(result.outcome)) return
  const { orderId, userId, outcome } = result
  console.error(JSON.stringify({
    event: kind === 'dispute' ? `dispute_${outcome}` : outcome === 'restored' || outcome === 'failed' ? 'refund_failed' : `refund_${outcome}`,
    orderId, userId, reference: event.p_reference,
    ...(kind === 'dispute' ? { resolution: event.p_resolution }
      : { refundReference: event.p_refund_reference, accessRestored: outcome === 'restored' })
  }))
}

export async function handlePaystackWebhook(req: Request) {
  const raw = await req.text()
  if (!await paystackSignatureValid(req, raw)) return errorResponse(401, 'Invalid signature.')
  const payload = JSON.parse(raw) as PaystackEvent
  // A database error answers 500, and Paystack then sends the event again.
  const refund = refundEvent(payload)
  if (refund) logEvent('refund', refund, (await supabase.rpc('apply_refund_event', refund).throwOnError()).data)
  const dispute = disputeEvent(payload)
  if (dispute) logEvent('dispute', dispute, (await supabase.rpc('apply_dispute_event', dispute).throwOnError()).data)
  const unreadable = !refund && !dispute && unreadableEvent(payload)
  if (unreadable) console.error(JSON.stringify(unreadable))

  const charge = payload.data as unknown as Charge | undefined
  if (payload.event === 'charge.success' && charge?.reference) {
    const { data: order } = await supabase.from('orders').select('*')
      .eq('payment_reference', charge.reference).maybeSingle().throwOnError()
    // A superseded order is 'failed' but its payment page may still be paid.
    if (order?.status === 'pending' || order?.status === 'failed') {
      const refused = await fulfillPayment(order, charge)
      if (refused) return refused
    }
  }
  return json({ received: true })
}

export async function handleMyOrders(req: Request): Promise<Response> {
  const guard = await requireUser(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items(*)')
    .eq('user_id', guard.profile.id)
    .order('created_at', { ascending: false })
  if (error) return failure(500, 'ORDERS_LOAD_FAILED', 'Failed to load orders.', error)

  const orders = (data ?? []).map((o) => ({
    id: o.id,
    userId: o.user_id,
    total: Number(o.total),
    status: o.status,
    paymentMethod: o.payment_method,
    createdAt: o.created_at,
    items: (o.order_items ?? []).map((it: { course_id: string; title: string; price: number }) => ({
      courseId: it.course_id,
      title: it.title,
      price: Number(it.price)
    }))
  }))
  return json({ orders })
}

export async function handleAdminListOrders(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const columns = '*, order_items(*), profiles!orders_user_id_fkey(id, name)'
  const [recent, ...flagged] = await Promise.all([
    supabase.from('orders').select(columns).order('created_at', { ascending: false }).limit(100),
    // Buyers owed a refund, unsettled refunds and disputes come first, however old.
    selectAll<{ id: string }>('orders', columns, { status: 'eq.completed', duplicate_course_ids: 'neq.{}' }),
    selectAll<{ id: string }>('orders', columns, { refund_status: 'in.(pending,failed,partial,needs_attention)' }),
    selectAll<{ id: string }>('orders', columns, { disputes: 'neq.{}' }),
    selectAll<{ id: string }>('orders', columns, { refund_alert: 'in.(failed_after_processed,failed_unidentified)' })
  ])
  const error = recent.error ?? flagged.find((result) => result.error)?.error
  if (error) return failure(500, 'ORDERS_LOAD_FAILED', 'Failed to load orders.', error)

  const found = flagged.flatMap((result) => result.data) as NonNullable<typeof recent.data>
  const first = [...new Map(found.map((o) => [o.id, o])).values()]
    .filter((o) => needsRefund(o) || needsAttention(o) || o.refund_status === 'pending')
  first.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  const listed = new Set(first.map((o) => o.id))
  const orders = [...first, ...(recent.data ?? []).filter((o) => !listed.has(o.id))].map((o) => ({
    id: o.id,
    userId: o.user_id,
    customerName: o.profiles?.name ?? 'Customer',
    total: Number(o.total),
    status: o.status,
    paymentMethod: o.payment_method,
    reference: o.payment_reference ?? undefined,
    needsRefund: needsRefund(o),
    duplicateCourseIds: o.duplicate_course_ids ?? [],
    refundStatus: o.refund_status ?? undefined,
    refundRequestedAt: o.refund_requested_at ?? undefined,
    refundReference: o.refund_reference ?? undefined,
    refundFailedReason: o.refund_failed_reason ?? undefined,
    refundAccessRestored: !!o.refund_restored,
    refundOverdue: refundOverdue(o),
    refundAlert: o.refund_alert ?? undefined,
    refundedAmount: refundedAmount(o),
    refundNotes: o.refund_notes ?? [],
    disputes: Object.entries((o as RefundState).disputes ?? {}).map(([id, d]) => ({ id, status: d.status, resolution: d.resolution ?? undefined })),
    needsAttention: needsAttention(o),
    createdAt: o.created_at,
    items: (o.order_items ?? []).map((it: { course_id: string; title: string; price: number }) => ({
      courseId: it.course_id,
      title: it.title,
      price: Number(it.price)
    }))
  }))
  return json({ orders })
}

export async function handleAdminRefundOrder(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const orderId = pathId(req, -2)
  if (!orderId) return errorResponse(404, 'Order not found.')

  const { data: order, error: loadError } = await supabase
    .from('orders')
    .select('*')
    .eq('id', orderId)
    .single()
  if (loadError || !order) return errorResponse(404, 'Order not found.')
  if (order.status === 'refunded') return errorResponse(409, 'This order has already been refunded.')
  if (order.status !== 'completed' || Number(order.total) <= 0) return errorResponse(409, 'Only completed paid orders can be refunded.')
  if (!order.payment_reference || !PAYSTACK_SECRET_KEY) return errorResponse(503, 'Cannot confirm a Paystack refund for this order.')

  let refundId: string | null = null
  try {
    const res = await fetch(`${PAYSTACK_API}/refund`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ transaction: order.payment_reference })
    })
    const data = await res.json().catch(() => null)
    if (res.ok && data?.status) {
      if (data.data?.id != null) refundId = String(data.data.id)
    } else {
      // An earlier attempt may have been accepted without finishing on our side.
      // Then this one is refused, and must still go on to remove access. That does
      // not settle the refund: Paystack may still fail it.
      const accepted = alreadyRefunded(data?.message) || (await paystackVerify(order.payment_reference)).data?.status === 'reversed'
      if (!accepted) {
        return errorResponse(502, data?.message ?? 'Paystack could not process the refund.')
      }
    }
  } catch {
    return errorResponse(502, 'Could not reach Paystack to process the refund.')
  }

  // Paystack has only accepted the refund. Access ends now; the refund webhook
  // events settle it, and give access back if it fails.
  const { data: refundStatus, error: updateError } = await supabase.rpc('request_refund', {
    p_order: order.id, p_failures: order.refund_failures ?? 0, p_refund_id: refundId
  })
  if (updateError) {
    console.error(`Order ${order.id}: refunded at Paystack but not here:`, updateError)
    return errorResponse(500, 'Paystack accepted the refund, but access was not removed. Refund the order again to finish.')
  }
  if (refundStatus === 'failed') return errorResponse(502, 'Paystack accepted the refund but could not complete it. Access was not removed.')

  return json({
    order: {
      id: order.id,
      userId: order.user_id,
      total: Number(order.total),
      status: 'refunded',
      refundStatus,
      paymentMethod: order.payment_method,
      reference: order.payment_reference ?? undefined,
      createdAt: order.created_at
    }
  })
}

// For refunds and disputes the webhook cannot settle: an admin records what the
// Paystack dashboard says.
export async function handleAdminResolveRefund(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const orderId = pathId(req, -3)
  if (!orderId) return errorResponse(404, 'Order not found.')
  const { outcome, note, expectedStatus, override } = await readBody(req)
  if (outcome !== 'processed' && outcome !== 'failed' && outcome !== 'dismissed') {
    return errorResponse(422, 'Outcome must be processed, failed or dismissed.')
  }
  if (typeof note !== 'string' || !note.trim() || note.length > 1000) return errorResponse(422, 'Add a note of up to 1000 characters.')
  // The refundStatus the admin saw, null if there was none: the decision is about that state only.
  if (expectedStatus !== null && typeof expectedStatus !== 'string') {
    return errorResponse(422, 'Reload the page and try again. The refund status you saw is required.')
  }
  const { data: refundStatus, error } = await supabase.rpc('settle_refund', {
    p_order: orderId, p_actor: guard.profile.id, p_outcome: outcome, p_note: note,
    p_expected: expectedStatus ?? 'none', p_override: override === true
  })
  if (error?.code === 'PT409') return json({ error: error.message, code: error.details || undefined }, 409)
  if (error?.code === 'P0002') return errorResponse(404, 'Order not found.')
  if (error) return failure(500, 'REFUND_RESOLVE_FAILED', 'Could not record this decision.', error)
  const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).single().throwOnError()
  return json({ order: { id: order.id, status: order.status, refundStatus: refundStatus ?? undefined,
    needsAttention: needsAttention(order), refundNotes: order.refund_notes } })
}

// ---------------------------------------------------------------------------
// Payments dashboard
// ---------------------------------------------------------------------------

export async function handleAdminPayments(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const { data: orders, error } = await selectAll<{
    id: string
    total: number
    status: string
    payment_method: string | null
    created_at: string
    duplicate_course_ids: string[]
    order_items: { price: number; share_percent: number | null }[]
  } & RefundState>('orders', 'id, total, status, payment_method, created_at, duplicate_course_ids, refund_status, refund_status_at, ' +
    'refund_alert, refunds_processed, disputes, attention_resolved_at, order_items(price, share_percent)')
  if (error) return failure(500, 'PAYMENTS_LOAD_FAILED', 'Failed to load payment data.', error)
  orders.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))

  const { gross, net, refunds, completed, refunded } = revenueTotals(orders)
  const byMethod: Record<string, { count: number; revenue: number }> = {}
  const months = lastMonths(new Date(), 6), monthStart = months[0]
  const monthly = months.map((d) => ({ m: d.toLocaleString('en-US', { month: 'short' }), revenue: 0 }))

  for (const o of orders) {
    if (o.status === 'completed') {
      const total = netTotal(o)
      const method = o.payment_method || 'other'
      byMethod[method] = byMethod[method] ?? { count: 0, revenue: 0 }
      byMethod[method].count++
      byMethod[method].revenue += total
      const d = new Date(o.created_at)
      if (d >= monthStart) {
        const idx = (d.getFullYear() - monthStart.getFullYear()) * 12 + (d.getMonth() - monthStart.getMonth())
        if (idx >= 0 && idx < 6) monthly[idx].revenue += total
      }
    }
  }

  const recent = orders.slice(0, 5).map((o) => ({
    id: o.id,
    total: Number(o.total) || 0,
    status: o.status,
    paymentMethod: o.payment_method ?? 'other',
    createdAt: o.created_at,
    needsRefund: needsRefund(o),
    refundStatus: o.refund_status ?? undefined
  }))

  return json({
    grossRevenue: gross,
    netRevenue: net,
    refunds,
    instructorPayouts: instructorPayouts(orders),
    // The rate for new orders. Payouts use the rate stored with each sale.
    instructorShare: (await loadSettings())?.instructor_share ?? 70,
    orderCount: orders.length,
    completedCount: completed,
    refundedCount: refunded,
    needsRefundCount: orders.filter(needsRefund).length,
    refundPendingCount: orders.filter((o) => o.refund_status === 'pending').length,
    refundFailedCount: orders.filter((o) => o.refund_status === 'failed' && needsAttention(o)).length,
    refundOverdueCount: orders.filter((o) => refundOverdue(o)).length,
    needsAttentionCount: orders.filter((o) => needsAttention(o)).length,
    monthly,
    byMethod,
    recent
  })
}
