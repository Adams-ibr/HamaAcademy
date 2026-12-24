import { test } from 'node:test'
import assert from 'node:assert/strict'
import { client, price, checkoutHost, RequestError } from '../mobile-app/src/api.ts'

test('mobile enrollment progress uses the authenticated API and preserves zero discounts', async t => {
  const patch = { completedLessons: ['first'], currentLessonId: 'first' }
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ enrollment: { progress: 50 } }))
  const result = await client('session')('me/enrollments/course', patch, 'PATCH')
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(new URL(url).pathname, '/api/auth/me/enrollments/course')
  assert.equal(options.headers.Authorization, 'Bearer session')
  assert.equal(options.method, 'PATCH')
  assert.deepEqual(JSON.parse(options.body), patch)
  assert.equal(result.enrollment.progress, 50)
  assert.equal(price({ price: 100, discountPrice: 0 }), 0)
})

test('mobile session survives transient failures but expires on rejection', async t => {
  let expired = 0
  const api = client('session', () => expired++)
  const responses = [503, 401]
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Unavailable' }, { status: responses.shift() }))
  await assert.rejects(api('me'), e => e instanceof RequestError && e.status === 503)
  assert.equal(expired, 0)
  await assert.rejects(api('me'), e => e instanceof RequestError && e.status === 401)
  assert.equal(expired, 1)
})

test('mobile checkout only opens Paystack authorization links', () => {
  assert.equal(checkoutHost('https://checkout.paystack.com/xyz123'), true)
  for (const url of ['http://checkout.paystack.com/xyz', 'https://checkout.paystack.com.other.test/code', 'https://example.test/']) {
    assert.equal(checkoutHost(url), false)
  }
})
