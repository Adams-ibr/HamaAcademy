import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, apiFetch, onUnauthorized } from '../src/lib/api/client.ts'
import { attemptOver, dropAnswers, keepAnswers, loadAnswers } from '../src/lib/attempt.ts'

test('catalogue requests share work until expiry or a successful write', async t => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => Response.json(++calls))
  const read = () => apiFetch('/api/auth/courses?featured=true')
  assert.deepEqual(await Promise.all([read(), read()]), [1, 1])
  assert.equal(await read(), 1)
  assert.equal(await apiFetch('/api/auth/courses?trending=true'), 2)
  now += 30001
  assert.equal(await read(), 3)
  await apiFetch('/api/auth/admin/courses', { method: 'POST', token: 'teacher' })
  assert.equal(await read(), 5)
})

test('private reads bypass the cache and failed public requests can retry', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1) return Response.json({ error: 'offline' }, { status: 503 })
    return Response.json(calls)
  })
  const path = '/api/auth/categories'
  await assert.rejects(apiFetch(path), /offline/)
  assert.equal(await apiFetch(path), 2)
  assert.equal(await apiFetch(path, { token: 'user' }), 3)
  assert.equal(await apiFetch(path), 2)
  assert.equal(await apiFetch('/api/auth/me/messages'), 4)
  assert.equal(await apiFetch('/api/auth/me/messages'), 5)
})

test('rate limited requests report how long to wait', async t => {
  for (const [headers, check] of [
    [{ 'Retry-After': '90' }, wait => wait === 90],
    [{ 'Retry-After': new Date(Date.now() + 120_000).toUTCString() }, wait => wait > 110 && wait <= 120],
    [{ 'Retry-After': 'soon' }, wait => wait === undefined],
    [{}, wait => wait === undefined]
  ]) {
    t.mock.method(globalThis, 'fetch', async () => new Response('{"error":"Slow down","code":"RATE_LIMITED"}', { status: 429, headers }))
    await assert.rejects(apiFetch('/api/auth/login', { method: 'POST', body: {} }), error => error.status === 429 && check(error.retryAfter))
  }
})

test('a rejected token is reported, a failed login is not', async t => {
  const rejected = []
  onUnauthorized(token => rejected.push(token))
  t.after(() => onUnauthorized(() => {}))
  const reply = status => t.mock.method(globalThis, 'fetch', async () => new Response('{"error":"No"}', { status }))
  reply(401)
  await assert.rejects(apiFetch('/api/auth/login', { method: 'POST', body: {} }))
  await assert.rejects(apiFetch('/api/auth/me/orders', { token: 'old' }))
  reply(500)
  await assert.rejects(apiFetch('/api/auth/me/orders', { token: 'ok' }))
  assert.deepEqual(rejected, ['old'])
})

test('answers in progress outlive a reload, and are dropped with their attempt', t => {
  const saved = new Map()
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const use = value => Object.defineProperty(globalThis, 'localStorage', { value, configurable: true })
  t.after(() => before ? Object.defineProperty(globalThis, 'localStorage', before) : delete globalThis.localStorage)
  use({ getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: k => saved.delete(k) })
  keepAnswers('one', { q: ['0', '2'] })
  assert.deepEqual([loadAnswers('one'), loadAnswers('two')], [{ q: ['0', '2'] }, {}])
  dropAnswers('one')
  assert.equal(saved.size, 0)
  saved.set('hama.attempt.one', '[1')
  assert.deepEqual(loadAnswers('one'), {})
  use(undefined) // switched off
  keepAnswers('one', {}); dropAnswers('one')
  assert.deepEqual(loadAnswers('one'), {})
})

test('only an attempt that has ended is given up', () => {
  const over = code => attemptOver(new ApiError(409, 'x', undefined, { code }))
  assert.deepEqual(['attempt_expired', 'attempts_used', 'attempt_not_started', undefined].map(over), ['expired', 'used', 'used', undefined])
  assert.deepEqual([attemptOver(new ApiError(0, 'offline')), attemptOver(new Error('x')), attemptOver(undefined)], [undefined, undefined, undefined])
})
