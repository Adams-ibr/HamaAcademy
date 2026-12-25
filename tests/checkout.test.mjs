import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkoutOutcome } from '../src/lib/checkoutOutcome.ts'

const url = 'https://checkout.paystack.com/abc123'
const paid = { order: { id: 'o1', status: 'completed' }, enrollments: [{ id: 'e1' }] }
const kind = (...args) => checkoutOutcome(...args).kind

test('starting checkout', () => {
  assert.deepEqual(checkoutOutcome(201, { authorizationUrl: url, reference: 'r1' }), { kind: 'redirect', url })
  assert.deepEqual(checkoutOutcome(200, { authorizationUrl: url, reference: 'r1', resumed: true }), { kind: 'redirect', url })
  assert.deepEqual(checkoutOutcome(200, paid), { kind: 'completed', ...paid })
  assert.deepEqual(checkoutOutcome(409, { code: 'payment_in_progress', reference: 'r1', authorizationUrl: url }),
    { kind: 'pending', reference: 'r1', continueUrl: url })
  assert.deepEqual(checkoutOutcome(409, { code: 'payment_in_progress' }), { kind: 'pending', reference: undefined, continueUrl: undefined })
  assert.deepEqual(checkoutOutcome(409, { error: 'Already enrolled.' }), { kind: 'rejected', message: 'Already enrolled.' })
  assert.equal(kind(502, { error: 'Paystack error' }), 'rejected')
  assert.equal(kind(0, null), 'rejected')
})

test('a success status without a completed order is not a purchase', () => {
  for (const [status, body] of [
    [202, { status: 'pending', code: 'payment_pending', reference: 'r1', order: { status: 'pending' } }],
    [200, { order: { status: 'pending' }, enrollments: [] }], [200, { order: { status: 'failed' } }], [200, {}], [200, undefined]
  ]) {
    assert.equal(kind(status, body, 'r1'), 'pending', JSON.stringify(body))
    assert.equal(checkoutOutcome(status, body, 'r1').reference, 'r1')
    assert.equal(kind(status, body), 'pending')
  }
})

test('checking a payment', () => {
  assert.equal(kind(200, paid, 'r1'), 'completed')
  assert.deepEqual(checkoutOutcome(409, { code: 'payment_abandoned', authorizationUrl: url }, 'r1'), { kind: 'abandoned', reference: 'r1', continueUrl: url })
  assert.equal(kind(409, { code: 'payment_failed' }, 'r1'), 'failed')
  assert.equal(kind(409, { code: 'payment_reversed' }, 'r1'), 'failed')
  assert.equal(kind(409, { code: 'order_refunded' }, 'r1'), 'refunded')
  assert.deepEqual(checkoutOutcome(400, { code: 'payment_mismatch' }, 'r1'), { kind: 'mismatch', reference: 'r1' })
  assert.equal(checkoutOutcome(503, { code: 'payment_not_finalized' }, 'r1').retry, true)
})

test('replies without a code always keep the reference', () => {
  for (const status of [0, 400, 401, 409, 422, 429, 500, 502, 503]) {
    assert.deepEqual(checkoutOutcome(status, { error: 'x' }, 'r1'), { kind: 'pending', reference: 'r1', continueUrl: undefined }, String(status))
  }
  // Orders are looked up per account, so this may be a payment made from another one.
  assert.deepEqual(checkoutOutcome(404, { error: 'Order not found.' }, 'r1'), { kind: 'notFound', reference: 'r1' })
})

test('payment links must be Paystack checkout pages', () => {
  for (const bad of ['http://checkout.paystack.com/a', 'https://checkout.paystack.com.evil.tld/a', 'https://evil.tld/checkout.paystack.com',
    'https://checkout.paystack.com@evil.tld/a', 'javascript:alert(1)', '//checkout.paystack.com/a', 5, null]) {
    assert.equal(kind(201, { authorizationUrl: bad, reference: 'r1' }), 'pending', String(bad))
    assert.equal(checkoutOutcome(409, { code: 'payment_abandoned', authorizationUrl: bad }, 'r1').continueUrl, undefined)
  }
})
