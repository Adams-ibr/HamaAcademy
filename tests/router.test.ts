// Exercise the real handler without binding a port or granting network access.
Deno.env.set('SUPABASE_URL', 'https://example.invalid')
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test-only')
Deno.env.set('PAYSTACK_SECRET_KEY', 'test-only')
Deno.env.set('ALLOWED_ORIGINS', 'https://academy.test')
Deno.env.delete('RESEND_API_KEY')
const { handleRequest } = await import('../supabase/functions/auth/router.ts')

Deno.test('protected routes reject anonymous requests across proxy prefixes', async () => {
  for (const path of [
    '/functions/v1/auth/me/messages',
    '/api/auth/admin/users',
    '/auth/me/enrollments/',
    '/me/assessments/example',
    '/admin/payments',
    '/me/teaching/report'
  ]) {
    const response = await handleRequest(new Request(`https://example.invalid${path}`))
    if (response.status !== 401 || response.headers.get('Cache-Control') !== 'private, no-store') {
      throw new Error(`${path}: expected an uncached 401, got ${response.status}`)
    }
  }
})

Deno.test('CORS preflight accepts only configured origins', async () => {
  for (const origin of ['https://academy.test', 'https://untrusted.test']) {
    const response = await handleRequest(new Request('https://example.invalid/auth/login', {
      method: 'OPTIONS', headers: { Origin: origin }
    }))
    const expected = origin === 'https://academy.test' ? origin : null
    if (response.status !== 204 || response.headers.get('Access-Control-Allow-Origin') !== expected) {
      throw new Error(`Unexpected preflight response for ${origin}`)
    }
  }
})

// Runs payment handlers against canned database and Paystack answers.
type Row = Record<string, unknown>
async function withBackend(state: {
  orders: Row[]
  rpc: (name: string, body: Row) => [number, unknown]
  paystack: (path: string) => [number, unknown] | null
}, run: (call: (method: string, path: string, body?: Row) => Promise<{ status: number; body: Row }>, logs: string[]) => Promise<void>) {
  const realFetch = globalThis.fetch, realError = console.error
  const logs: string[] = []
  const profile = { id: 'user', email: 'u@example.com', role: 'admin', is_active: true }
  globalThis.fetch = async (input, init) => {
    const request = new Request(input as RequestInfo, init)
    const { host, pathname, searchParams } = new URL(request.url)
    if (host === 'api.paystack.co') {
      const answer = state.paystack(pathname)
      if (!answer) throw new TypeError('network down')
      return Response.json(answer[1], { status: answer[0] })
    }
    const table = pathname.split('/').at(-1)!
    if (pathname.includes('/rpc/')) {
      const [status, body] = state.rpc(table, await request.json())
      return Response.json(body, { status })
    }
    let rows: Row[] = table === 'profiles' ? [profile] : table === 'user_sessions' ? [{ user_id: 'user' }] : []
    if (table === 'orders') {
      const id = searchParams.get('id'), flagged = searchParams.get('duplicate_course_ids')
      rows = state.orders.filter((o) => (!id || (id.startsWith('eq.') ? id === `eq.${o.id}` : String(o.id) > id.slice(3))) &&
        (!flagged || (o.duplicate_course_ids as unknown[]).length))
      if (request.method === 'PATCH') { const patch = await request.json(); rows.forEach((o) => Object.assign(o, patch)) }
      else rows = rows.slice(0, Number(searchParams.get('limit') ?? 1000))
    }
    const single = request.headers.get('accept')?.includes('pgrst.object')
    return Response.json(single ? rows[0] : rows)
  }
  console.error = (...args) => { logs.push(args.map((a) => typeof a === 'string' ? a : JSON.stringify(a)).join(' ')) }
  try {
    await run(async (method, path, body) => {
      const response = await handleRequest(new Request(`https://example.invalid/auth${path}`, {
        method, headers: { Authorization: 'Bearer token' }, body: body && JSON.stringify(body)
      }))
      return { status: response.status, body: await response.json() }
    }, logs)
  } finally {
    globalThis.fetch = realFetch
    console.error = realError
  }
}
const ID = '00000000-0000-4000-8000-000000000001'
const sampleOrder = (over: Row = {}): Row => ({
  id: 'a', user_id: 'user', total: 100, status: 'pending', payment_method: 'paystack', payment_reference: 'ref', order_items: [],
  authorization_url: null, duplicate_course_ids: [], created_at: '2026-01-01T00:00:00Z', ...over
})
function equal(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${label}: ${JSON.stringify(actual)}`)
}

Deno.test('an old pending order is never replaced without an answer from Paystack', async () => {
  const charge = { status: 'success', reference: 'ref', amount: 10000, currency: 'NGN' }
  for (const [answer, status, orderStatus] of [
    [null, 409, 'pending'], [[500, null], 409, 'pending'], [[401, { status: false, message: 'Invalid key' }], 409, 'pending'],
    [[200, { status: true, data: { ...charge, status: 'ongoing' } }], 200, 'pending'],
    [[200, { status: true, data: charge }], 200, 'completed'],
    [[200, { status: true, data: { ...charge, status: 'abandoned' } }], 201, 'failed'],
    [[400, { status: false, message: 'Transaction reference not found' }], 201, 'failed']
  ] as [[number, unknown] | null, number, string][]) {
    const orders = [sampleOrder({ authorization_url: 'https://checkout.paystack.com/old' })]
    let created = 0
    await withBackend({
      orders,
      rpc: (name) => {
        if (name === 'fulfill_order') { orders[0].status = 'completed'; return [200, null] }
        if (orders[0].status === 'pending') return [409, { code: 'PT409', message: '', details: '{"orderId":"a","resumable":true,"expired":true}' }]
        created++
        return [200, sampleOrder({ id: 'b' })]
      },
      paystack: (path) => path.endsWith('/initialize')
        ? [200, { status: true, data: { authorization_url: 'https://checkout.paystack.com/x' } }] : answer
    }, async (call) => {
      const result = await call('POST', '/checkout', { courseIds: [ID] })
      equal([result.status, orders[0].status, created], [status, orderStatus, status === 201 ? 1 : 0], JSON.stringify(answer))
      if (status === 409) equal(result.body.code, 'payment_in_progress', 'code')
    })
  }
})

Deno.test('a duplicate charge is logged and listed first, beyond the usual limit', async () => {
  const orders = [sampleOrder()]
  const paystack = () => [200, { status: true, data: { status: 'success', reference: 'ref', amount: 10000, currency: 'NGN' } }] as [number, unknown]
  await withBackend({ orders, paystack, rpc: () => {
    Object.assign(orders[0], { status: 'completed', duplicate_course_ids: ['c1'] })
    return [200, null]
  } }, async (call, logs) => {
    equal((await call('POST', '/checkout/verify', { reference: 'ref' })).status, 200, 'verify')
    equal(JSON.parse(logs[0]), { event: 'duplicate_charge', orderId: 'a', userId: 'user', reference: 'ref', courseIds: ['c1'] }, 'log')
  })
  const flagged = sampleOrder({ id: 'z', status: 'completed', duplicate_course_ids: ['c1'] })
  const many = Array.from({ length: 150 }, (_, i) => sampleOrder({ id: `m${i}` }))
  await withBackend({ orders: [...many, flagged], paystack, rpc: () => [200, null] }, async (call) => {
    const listed = (await call('GET', '/admin/orders')).body.orders as Row[]
    equal([listed.length, listed[0].id, listed[0].needsRefund], [101, 'z', true], 'list')
  })
})

Deno.test('a refund accepted by Paystack is finished by a retry', async () => {
  for (const [message, chargeStatus, retry] of [
    ['Transaction has been fully reversed', 'success', 200],
    ['Some other wording', 'reversed', 200],
    ['Insufficient balance', 'success', 502]
  ] as const) {
    let refunds = 0, revoked = 0, broken = true
    await withBackend({
      orders: [sampleOrder({ id: ID, status: 'completed' })],
      paystack: (path) => path.endsWith('/refund')
        ? refunds++ ? [400, { status: false, message }] : [200, { status: true }]
        : [200, { status: true, data: { status: chargeStatus } }],
      rpc: () => broken ? [500, { message: 'database down' }] : (revoked++, [200, null])
    }, async (call, logs) => {
      equal((await call('POST', `/admin/orders/${ID}/refund`)).status, 500, 'first attempt')
      if (!logs[0]?.includes('refunded at Paystack but not here')) throw new Error('failure not logged')
      broken = false
      equal([(await call('POST', `/admin/orders/${ID}/refund`)).status, revoked], [retry, retry === 200 ? 1 : 0], message)
    })
  }
})
