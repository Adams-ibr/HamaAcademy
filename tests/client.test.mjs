import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, apiFetch, onUnauthorized } from '../src/lib/api/client.ts'
import { readFileSync } from 'node:fs'
import { attemptOver, clearAnswers, dropAnswers, endedResult, keepAnswers, loadAnswers } from '../src/lib/attempt.ts'
import * as web from '../src/lib/attempt.ts'
import * as mobile from '../mobile-app/src/quiz.ts'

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

test('unsent answers outlive a reload, belong to one user, and go when someone signs out', t => {
  const saved = new Map([['other', 'x']])
  t.after(() => { delete globalThis.localStorage })
  globalThis.localStorage = {
    get length() { return saved.size }, key: i => [...saved.keys()][i] ?? null,
    getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: k => saved.delete(k)
  }
  keepAnswers('ada', 'one', { q: ['0', '2'] })
  keepAnswers('ada', 'two', { q: '1' })
  keepAnswers('ben', 'one', { q: '3' })
  assert.deepEqual([loadAnswers('ada', 'one'), loadAnswers('ben', 'one'), loadAnswers('ben', 'two')], [{ q: ['0', '2'] }, { q: '3' }, {}])
  dropAnswers('ada', 'one')
  assert.deepEqual([loadAnswers('ada', 'one'), loadAnswers('ada', 'two')], [{}, { q: '1' }])
  clearAnswers()
  assert.deepEqual([...saved.keys()], ['other'])
  saved.set('hama.attempt.ada.one', '[1')
  assert.deepEqual(loadAnswers('ada', 'one'), {})
  delete globalThis.localStorage
  keepAnswers('ada', 'one', {}); dropAnswers('ada', 'one'); clearAnswers()
  assert.deepEqual(loadAnswers('ada', 'one'), {})
})

test('signing out clears unsent answers, an expired session does not', () => {
  const store = readFileSync('src/lib/store.tsx', 'utf8')
  const body = name => store.slice(store.indexOf(`const ${name} = useCallback`)).split('\n  }, [')[0]
  assert.match(body('logout'), /clearAnswers\(\)/)
  assert.doesNotMatch(body('clearSession'), /clearAnswers/)
})

const tick = () => new Promise(resolve => { setImmediate(resolve) })
const answered = (code, result) => ({ body: { code, result }, details: { code, result } })

for (const [name, { DraftSync, finishAttempt }] of Object.entries({ web, mobile })) {
  const open = (options = {}) => {
    const log = { sent: [], kept: undefined, ended: 0 }
    const sync = new DraftSync({
      draft: {}, kept: {}, ended: () => { log.ended++ }, local: { keep: a => { log.kept = a }, drop: () => { log.kept = undefined } },
      send: async a => { log.sent.push(a); await options.reply?.() }, ...options
    })
    return { sync, log }
  }

  test(`${name}: answers are sent while the learner works`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const errors = []
    const { sync, log } = open({ draft: { a: '1', b: '1' }, reply: async () => { if (errors.length) throw errors.shift() } })
    t.mock.timers.tick(60000); await tick()
    assert.deepEqual([sync.answers, log.sent], [{ a: '1', b: '1' }, []], 'an idle device writes nothing')
    sync.edit({ a: '2' }); t.mock.timers.tick(1500); sync.edit({ a: '3' }); t.mock.timers.tick(500); await tick()
    assert.deepEqual([log.sent, log.kept, sync.dirty], [[{ a: '3' }], undefined, false], 'together, although typing goes on')
    errors.push(new Error('offline'))
    sync.edit({ a: '4' }); t.mock.timers.tick(2000); await tick()
    assert.deepEqual([log.kept, sync.dirty], [{ a: '4' }, true], 'kept here while offline')
    t.mock.timers.tick(10000); await tick()
    assert.deepEqual([log.sent.length, log.kept, sync.dirty], [3, undefined, false], 'sent again')
    errors.push(answered('attempt_ended'))
    sync.edit({ a: '5' }); t.mock.timers.tick(2000); await tick(); t.mock.timers.tick(60000); await tick()
    assert.deepEqual([log.ended, log.sent.length], [1, 4], 'stops when the attempt has ended')
  })

  test(`${name}: what a device could not send wins over the stored draft`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const { sync, log } = open({ draft: { a: '1', b: '1' }, kept: { b: '2' } })
    t.mock.timers.tick(0); await tick()
    assert.deepEqual([sync.answers, log.sent], [{ a: '1', b: '2' }, [{ a: '1', b: '2' }]])
  })

  test(`${name}: at the deadline only newer answers are sent, and it tries until the allowance ends`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const finish = async (sync, replies, active = () => true) => {
      let time = 0
      const sent = [], notes = [], waits = []
      const result = await finishAttempt({
        sync, active, now: () => time, wait: async ms => { waits.push(ms); time += ms }, failed: note => notes.push(note),
        send: async body => {
          sent.push(body)
          const reply = replies.length > 1 ? replies.shift() : replies[0]
          if (reply !== 'ok') throw reply
          return reply
        }
      }).catch(error => ({ error }))
      return { result, sent, notes, waits, time }
    }
    const offline = new Error('offline')
    const idle = await finish(open({ draft: { a: '1' } }).sync, ['ok'])
    assert.deepEqual([idle.sent, idle.waits], [[{ fromDraft: true }], [5000]], 'an idle device lets the other go first')

    const dirty = open().sync
    dirty.edit({ a: '2' })
    const late = await finish(dirty, [offline, offline, 'ok'])
    assert.deepEqual([late.sent.at(-1), late.notes, late.result], [{ answers: { a: '2' } }, ['unsaved', 'unsaved'], 'ok'])

    const synced = open().sync
    synced.edit({ a: '2' }); await synced.flush()
    const lost = await finish(synced, [offline])
    assert.deepEqual([lost.sent[0], lost.notes[0], lost.result.error, lost.waits[0]], [{ fromDraft: true }, 'saved', offline, 1000])
    assert.ok(lost.time >= 40000 && lost.time < 50000, 'until the server must have closed it')

    const over = answered('attempt_expired')
    assert.deepEqual([(await finish(synced, [answered('attempt_running'), over])).notes, (await finish(synced, [over])).sent.length], [[undefined], 1])
    assert.deepEqual((await finish(synced, ['ok'], () => false)).sent, [], 'the learner left')
  })
}

test('only an attempt that has ended is given up', () => {
  const over = code => attemptOver(new ApiError(409, 'x', undefined, { code }))
  assert.deepEqual(['attempt_expired', 'attempts_used', 'attempt_not_started', 'attempt_submitted', 'attempt_running', undefined].map(over),
    ['expired', 'used', 'used', 'used', undefined, undefined])
  assert.deepEqual([endedResult(new ApiError(409, 'x', undefined, { code: 'attempt_expired', result: { score: 5 } })), endedResult(new Error('x'))], [{ score: 5 }, undefined])
  assert.deepEqual([attemptOver(new ApiError(0, 'offline')), attemptOver(new Error('x')), attemptOver(undefined)], [undefined, undefined, undefined])
})

test('only an explicit press starts an attempt', () => {
  const page = readFileSync('src/pages/Assessments.tsx', 'utf8'), app = readFileSync('mobile-app/src/Study.tsx', 'utf8')
  assert.match(page, /startRef\.current\(res\.assessment\.attempt\.id\)/)
  assert.match(page, /start\(assessment\.attempt\?\.id\)/)
  assert.match(app, /if \(item\.attempt\) void begin\(item\.attempt\.id\)/)
  assert.doesNotMatch(page + app, /(startRef\.current|[^\w.]begin)\(\)/)
})
