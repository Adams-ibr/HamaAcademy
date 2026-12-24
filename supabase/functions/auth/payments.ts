import {
  PAYSTACK_API,
  PAYSTACK_PUBLIC_KEY,
  PAYSTACK_SECRET_KEY,
  corsOrigin,
  errorResponse,
  json,
  readBody,
  supabase
} from './runtime.ts'
import { matchesPayment, type Charge } from './rules.ts'
import { loadEnrollmentCourses } from './enrollments.ts'
import { mapEnrollment } from './courses.ts'
import { requireAdmin, requireUser } from './identity.ts'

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
      return { error: data?.message ?? 'Paystack could not initialize this payment.' }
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
      return { error: data?.message ?? 'Paystack could not verify this payment.' }
    }
    return { data: data.data as Charge }
  } catch {
    return { error: 'Could not reach Paystack. Please try again.' }
  }
}

async function paystackSignatureValid(req: Request, rawBody: string): Promise<boolean> {
  const signature = req.headers.get('x-paystack-signature')
  if (!signature || !PAYSTACK_SECRET_KEY) return false
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(PAYSTACK_SECRET_KEY),
      { name: 'HMAC', hash: 'SHA-512' },
      false,
      ['sign']
    )
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody))
    const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('')
    return hex === signature
  } catch {
    return false
  }
}

async function fulfillPayment(order: { id: string; status: string; payment_reference: string; total: number }, charge: Charge) {
  if (!matchesPayment(order, charge)) return errorResponse(400, 'Payment does not match this order.')
  if (order.status !== 'pending') return errorResponse(409, 'Order is not pending.')
  const { error } = await supabase.rpc('fulfill_order', {
    p_order: order.id, p_reference: charge.reference, p_kobo: charge.amount
  })
  return error ? errorResponse(503, 'Could not finalize payment. Please retry verification.') : null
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
    order: { id, userId, total: Number(order.total), status: order.status, paymentMethod: order.payment_method, createdAt: order.created_at, items },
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
  const reference = paystackReference()
  const { data: order, error } = await supabase.rpc('start_order', {
    p_user: guard.profile.id, p_courses: courseIds, p_reference: PAYSTACK_SECRET_KEY ? reference : null
  })
  if (error || !order) return errorResponse(409, 'Could not start checkout. Check enrollment, course availability and payment configuration.')
  if (order.status === 'completed') return completedOrder(order.id, guard.profile.id)
  const init = await paystackInitialize(guard.profile.email, Number(order.total) * 100, reference,
    `${corsOrigin(req)}/${mobile === true ? 'mobile-checkout' : 'checkout'}`, { user_id: guard.profile.id, course_ids: courseIds })
  if ('error' in init) {
    // Initialization can time out after Paystack accepts the request. A signed
    // callback must still be able to settle that pending reference.
    return errorResponse(502, init.error)
  }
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
  if (order.status !== 'completed') {
    const verified = await paystackVerify(reference)
    if ('error' in verified) return errorResponse(502, verified.error)
    const failure = await fulfillPayment(order, verified.data)
    if (failure) return failure
  }
  return completedOrder(order.id, guard.profile.id)
}

export async function handlePaystackWebhook(req: Request) {
  const raw = await req.text()
  if (!await paystackSignatureValid(req, raw)) return errorResponse(401, 'Invalid signature.')
  const payload = JSON.parse(raw) as { event?: string; data?: Charge }
  if (payload.event === 'charge.success' && payload.data?.reference) {
    const { data: order } = await supabase.from('orders').select('*')
      .eq('payment_reference', payload.data.reference).maybeSingle().throwOnError()
    if (order?.status === 'pending') {
      const failure = await fulfillPayment(order, payload.data)
      if (failure) return failure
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
  if (error) return errorResponse(500, 'Failed to load orders: ' + error.message)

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

  const { data, error } = await supabase
    .from('orders')
    .select('*, order_items(*), profiles!orders_user_id_fkey(id, name)')
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) return errorResponse(500, 'Failed to load orders: ' + error.message)

  const orders = (data ?? []).map((o) => ({
    id: o.id,
    userId: o.user_id,
    customerName: o.profiles?.name ?? 'Customer',
    total: Number(o.total),
    status: o.status,
    paymentMethod: o.payment_method,
    reference: o.payment_reference ?? undefined,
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

  const url = new URL(req.url)
  const orderId = url.pathname.split('/').filter(Boolean).at(-2) ?? ''
  if (!orderId) return errorResponse(422, 'Order id is required.')

  const { data: order, error: loadError } = await supabase
    .from('orders')
    .select('*')
    .eq('id', orderId)
    .single()
  if (loadError || !order) return errorResponse(404, 'Order not found.')
  if (order.status === 'refunded') return errorResponse(409, 'This order has already been refunded.')
  if (order.status !== 'completed' || Number(order.total) <= 0) return errorResponse(409, 'Only completed paid orders can be refunded.')
  if (!order.payment_reference || !PAYSTACK_SECRET_KEY) return errorResponse(503, 'Cannot confirm a Paystack refund for this order.')

  if (order.payment_reference && PAYSTACK_SECRET_KEY) {
    try {
      const res = await fetch(`${PAYSTACK_API}/refund`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ transaction: order.payment_reference })
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.status) {
        return errorResponse(502, data?.message ?? 'Paystack could not process the refund.')
      }
    } catch {
      return errorResponse(502, 'Could not reach Paystack to process the refund.')
    }
  }

  const { error: updateError } = await supabase
    .from('orders')
    .update({ status: 'refunded' })
    .eq('id', order.id)
  if (updateError) return errorResponse(500, 'Failed to refund order: ' + updateError.message)

  return json({
    order: {
      id: order.id,
      userId: order.user_id,
      total: Number(order.total),
      status: 'refunded',
      paymentMethod: order.payment_method,
      reference: order.payment_reference ?? undefined,
      createdAt: order.created_at
    }
  })
}

// ---------------------------------------------------------------------------
// Payments dashboard
// ---------------------------------------------------------------------------

const INSTRUCTOR_SHARE = 0.7

export async function handleAdminPayments(req: Request): Promise<Response> {
  const guard = await requireAdmin(req)
  if (guard instanceof Response) return guard

  const { data, error } = await supabase
    .from('orders')
    .select('id, total, status, payment_method, created_at')
    .order('created_at', { ascending: false })
  if (error) return errorResponse(500, 'Failed to load payment data: ' + error.message)

  const orders = (data ?? []) as {
    id: string
    total: number
    status: string
    payment_method: string | null
    created_at: string
  }[]

  let gross = 0
  let refunds = 0
  let completed = 0
  let refundedCount = 0
  const byMethod: Record<string, { count: number; revenue: number }> = {}
  const monthStart = new Date()
  monthStart.setMonth(monthStart.getMonth() - 5)
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)
  const monthly: { m: string; revenue: number }[] = []
  for (let i = 0; i < 6; i++) {
    const d = new Date(monthStart.getFullYear(), monthStart.getMonth() + i, 1)
    monthly.push({ m: d.toLocaleString('en-US', { month: 'short' }), revenue: 0 })
  }

  for (const o of orders) {
    const total = Number(o.total) || 0
    if (o.status === 'completed') {
      gross += total
      completed++
      const method = o.payment_method || 'other'
      byMethod[method] = byMethod[method] ?? { count: 0, revenue: 0 }
      byMethod[method].count++
      byMethod[method].revenue += total
      const d = new Date(o.created_at)
      if (d >= monthStart) {
        const idx = (d.getFullYear() - monthStart.getFullYear()) * 12 + (d.getMonth() - monthStart.getMonth())
        if (idx >= 0 && idx < 6) monthly[idx].revenue += total
      }
    } else if (o.status === 'refunded') {
      refunds += total
      refundedCount++
    }
  }

  const net = gross - refunds
  const recent = orders.slice(0, 5).map((o) => ({
    id: o.id,
    total: Number(o.total) || 0,
    status: o.status,
    paymentMethod: o.payment_method ?? 'other',
    createdAt: o.created_at
  }))

  return json({
    grossRevenue: gross,
    netRevenue: net,
    refunds,
    instructorPayouts: Math.round(gross * INSTRUCTOR_SHARE),
    orderCount: orders.length,
    completedCount: completed,
    refundedCount,
    monthly,
    byMethod,
    recent
  })
}
