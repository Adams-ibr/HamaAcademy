import { test } from 'node:test'
import assert from 'node:assert/strict'
import { client, price, checkoutHost, checkoutReturn, inTurn, joinPages, money, naira, pagedCatalogue, paymentAnswer, paymentChecks, paymentPage, paymentRefusal, RequestError, supportAddress, supportFallback, supportLink, waitMinutes } from '../mobile-app/src/api.ts'
import { articlePage, coverSource, hasPlayer, isExternal, isHtml, isSafeRedirect, minutes, paragraphs, parseVideo, resign, unsigned } from '../mobile-app/src/media.ts'
import { canGoBack, navigate, start, top } from '../mobile-app/src/navigation.ts'
import { readFileSync } from 'node:fs'
import { keepProgress, sendProgress, StudySession, studySession, unsentProgress } from '../mobile-app/src/course.ts'
import { date, dateTime, known, language, pickLanguage, setLanguage, subscribeLanguage, t as say, worded } from '../mobile-app/src/i18n.ts'
import { en } from '../mobile-app/src/locales/en.ts'
import { ha } from '../mobile-app/src/locales/ha.ts'
import { ProgressStore } from '../mobile-app/src/progress.ts'
import { AnswerStore, attemptOver, secondsLeft, timeoutNote } from '../mobile-app/src/quiz.ts'

/** Runs one test in English. The app starts in Hausa. */
const inEnglish = t => { setLanguage('en'); t.after(() => setLanguage('ha')) }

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

test('mobile keeps HTTP status for non-JSON errors and reserves offline for network failures', async t => {
  const replies = [
    new Response('<html>Bad gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }),
    new Response('{broken', { status: 500, headers: { 'Content-Type': 'application/json' } }),
    new Response(JSON.stringify({ error: 'Server said no' }), { status: 400, headers: { 'Content-Type': 'application/json' } })
  ]
  t.mock.method(globalThis, 'fetch', async () => replies.shift())
  await assert.rejects(client()('login', {}), e => e instanceof RequestError && e.status === 502 && e.wording.key === 'network.failed')
  await assert.rejects(client()('login', {}), e => e instanceof RequestError && e.status === 500 && e.wording.key === 'network.failed')
  await assert.rejects(client()('login', {}), e => e instanceof RequestError && e.status === 400 && e.message === 'Server said no')
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Network request failed') })
  await assert.rejects(client()('login', {}), e => e instanceof RequestError && e.status === 0 && e.wording.key === 'network.offline')
})

test('mobile checkout opens safe app redirects and blocks script schemes', () => {
  for (const url of ['https://bank.test/pay', 'intent://pay#Intent;scheme=https;package=com.bank;end', 'gtworld://pay',
    'hamaacademy://checkout', 'mailto:support@hama.test']) assert.equal(isSafeRedirect(url), true, url)
  for (const url of ['javascript:alert(1)', 'file:///sdcard/x', 'data:text/html,hi', 'vbscript:x', 'intent://x y',
    'intent://x#Intent;S.browser_fallback_url=javascript:alert(1);end', 'content://x', '']) assert.equal(isSafeRedirect(url), false, url)
})

test('mobile checkout only opens Paystack authorization links', () => {
  assert.equal(checkoutHost('https://checkout.paystack.com/xyz123'), true)
  for (const url of ['http://checkout.paystack.com/xyz', 'https://checkout.paystack.com.other.test/code', 'https://example.test/']) {
    assert.equal(checkoutHost(url), false)
  }
})

test('mobile checkout recognises the return page without trusting it', () => {
  const site = 'https://www.hamaacademy.com'
  for (const url of [`${site}/mobile-checkout?trxref=HMA-1&reference=HMA-1`, 'https://hamaacademy.com/checkout/?reference=HMA-1',
    'https://standard.paystack.co/close', 'hamaacademy://checkout']) assert.equal(checkoutReturn(url, site), true, url)
  for (const url of [`${site}/mobile-checkout`, `${site}/courses?reference=1`, 'http://www.hamaacademy.com/checkout?reference=1',
    'https://hamaacademy.com.evil.test/checkout?reference=1', 'https://checkout.paystack.com/abc', 'nonsense']) {
    assert.equal(checkoutReturn(url, site), false, url)
  }
  assert.equal(paymentPage('http://10.0.2.2:8787/pay/HMA-1', 'http://10.0.2.2:8787'), true)
  assert.equal(paymentPage('http://10.0.2.2:8787/pay/HMA-1', site), false)
  assert.equal(paymentPage(`${site}/pay/HMA-1`, site), false)
})

test('mobile video links play in the app only over https', () => {
  const youtube = 'https://www.youtube-nocookie.com/embed/YqQx75OPRa0?rel=0&playsinline=1'
  for (const url of ['https://youtu.be/YqQx75OPRa0?t=10', 'https://www.youtube.com/watch?list=x&v=YqQx75OPRa0', 'https://m.youtube.com/shorts/YqQx75OPRa0',
    'https://www.youtube.com/embed/YqQx75OPRa0', 'https://www.youtube-nocookie.com/embed/YqQx75OPRa0', ' https://youtube-nocookie.com/embed/YqQx75OPRa0 ']) {
    assert.deepEqual(parseVideo(url), { kind: 'embed', url: youtube }, url)
  }
  assert.equal(parseVideo('https://vimeo.com/76979871').url, 'https://player.vimeo.com/video/76979871')
  assert.equal(parseVideo('https://vimeo.com/76979871/ab12cd').url, 'https://player.vimeo.com/video/76979871?h=ab12cd')
  assert.equal(parseVideo('https://player.vimeo.com/video/76979871?h=ab12cd').url, 'https://player.vimeo.com/video/76979871?h=ab12cd')
  assert.equal(parseVideo('https://project.supabase.co/storage/v1/object/sign/course-media/a/b/c.mp4?token=x').kind, 'file')
  assert.equal(parseVideo('https://youtube.com.evil.test/embed/YqQx75OPRa0').kind, 'file')
  assert.equal(parseVideo('https://www.youtube.com/@hama').open, 'https://www.youtube.com/@hama')
  assert.equal(parseVideo('http://youtu.be/YqQx75OPRa0').kind, 'unsupported')
  for (const url of ['javascript:alert(1)', 'file:///sdcard/x.mp4', 'nonsense', '', undefined]) {
    assert.equal(parseVideo(url).kind, 'unsupported')
    assert.equal(parseVideo(url).open, undefined)
  }
  // Each reason is the end of a key, so that it can be said in both languages.
  for (const [url, reason] of [['', 'missing'], ['nonsense', 'invalid'], ['http://youtu.be/YqQx75OPRa0', 'insecure'],
    ['https://www.youtube.com/@hama', 'youtube'], ['https://vimeo.com/about', 'vimeo']]) {
    assert.equal(parseVideo(url).reason, reason, url)
    assert.ok(Object.hasOwn(en, `video.${reason}`))
  }
})

test('mobile covers decode the course editor placeholder and reject what cannot be drawn', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><text x="320">Baƙi ɗa ’yan</text></svg>'
  const boxed = svg.replace('<svg', '<svg viewBox="0 0 640 360"')
  assert.deepEqual(coverSource(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`), { kind: 'svg', xml: boxed })
  assert.deepEqual(coverSource(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`), { kind: 'svg', xml: boxed })
  assert.equal(coverSource('https://example.test/a.jpg').kind, 'image')
  for (const bad of [undefined, null, '', 'http://example.test/a.jpg', 'data:image/svg+xml;utf8,%E0%A4%A', 'data:text/html,<b>x']) {
    assert.equal(coverSource(bad).kind, 'none')
  }
})

test('mobile covers draw only the shapes the course editor writes', () => {
  const cover = xml => coverSource(`data:image/svg+xml,${encodeURIComponent(xml)}`).kind
  const box = (inside, attributes = 'width="640" height="360"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${inside}</svg>`
  // CourseStudio.tsx placeholderThumb, and the sample covers in src/lib/data.ts.
  assert.equal(cover(box('<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1e3a8a"/><stop offset="100%" stop-color="#7c3aed"/></linearGradient></defs><rect width="640" height="360" fill="url(#g)"/><text x="320" y="190" font-family="system-ui" font-size="28" fill="#ffffff" text-anchor="middle" opacity="0.85">HamaAcademy</text>')), 'svg')
  assert.equal(cover(box('<rect width="640" height="360" fill="#123564"/><text x="320" y="185" font-family="system-ui" font-size="26" fill="#ffffff" text-anchor="middle" opacity="0.9">Python & Data</text>')), 'svg')
  // A path like the first one closed the Android app.
  for (const bad of ["<svg width='10' height='5'><path d='foo'/></svg>", box('<image href="https://evil.test/a.png"/>'), box('<use href="#g"/>'),
    box('<rect width="foo" height="5"/>'), box('<rect width="-1" height="5"/>'), box('<rect width="10" height="5" transform="foo"/>'),
    box('<rect width="10" height="5" fill="url(https://evil.test)"/>'), box('<rect width="10" height="5" onclick="x()"/>'), box('<text>a</tspan>'),
    box('<rect width="10" height="5">'), box('', 'viewBox="0 0 0 0"'), box('loose text'), box('<svg/>'), box('') + box(''), box('').slice(0, -1), 'x' + box(''),
    '<!DOCTYPE svg [<!ENTITY a "b">]>' + box(''), box('<text>' + 'a'.repeat(20000) + '</text>'), box('<rect width="1" height="1"/>'.repeat(100)),
    '<rect width="1" height="1"/>', '<svg', '']) assert.equal(cover(bad), 'none', bad.slice(0, 120))
})

test('mobile lesson text keeps code and decodes entities', () => {
  assert.equal(isHtml('Use List<String> when a < b && c > d'), false)
  assert.equal(isHtml('Tom &amp; Jerry'), false)
  assert.equal(isHtml('One<br>two'), true)
  assert.deepEqual(paragraphs('a &lt; b &amp;&amp; c\r\n\r\nSannu&nbsp;ku &#8358;5 &#x2713; &unknown; &amp;lt;\n\n\n'),
    ['a < b && c', 'Sannu ku ₦5 ✓ &unknown; &lt;'])
})

test('mobile lesson markup runs no scripts and frames only known players', () => {
  const html = articlePage(`Intro List<String>
<script>steal()</script><meta http-equiv="refresh" content="0;url=https://evil.test"><base href="https://evil.test">
<iframe src="https://youtu.be/pQN-pnXPaVg" width="100%"></iframe>
<iframe src="https://evil.test/?a=1&amp;b=2"></iframe><iframe src="javascript:alert(1)"></iframe>
<figure><img src="https://example.test/a.png"></figure><p><a href="https://example.test/a.pdf">PDF</a></p>`)
  const body = html.slice(html.indexOf('<body'))
  assert.match(html, /default-src 'none'/)
  assert.doesNotMatch(html, /script-src|unsafe-eval/)
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<body'))
  assert.match(body, /<p>Intro List&lt;String><\/p>/)
  assert.doesNotMatch(body, /steal|<meta|<base|javascript:/)
  assert.deepEqual([...body.matchAll(/<iframe src="([^"]+)"/g)].map(m => m[1]), ['https://www.youtube-nocookie.com/embed/pQN-pnXPaVg?rel=0&amp;playsinline=1'])
  assert.match(body, /<a href="https:\/\/evil\.test\/\?a=1&amp;b=2">/)
  assert.match(body, /<img src="https:\/\/example\.test\/a\.png">/)
  assert.match(body, /a\.pdf">PDF/)
  assert.equal(hasPlayer(html), true)
  assert.equal(hasPlayer(articlePage('<p>One</p><iframe src="https://evil.test"></iframe>')), false)
  for (const url of ['intent://x', 'hamaacademy://checkout', 'file:///etc/hosts', 'javascript:alert(1)']) assert.equal(isExternal(url), false)
})

test('mobile lesson pages use only styles that the WebView of Android 10 knows', () => {
  const css = /<style>([\s\S]*?)<\/style>/.exec(articlePage('<iframe src="https://youtu.be/pQN-pnXPaVg"></iframe>'))[1]
  assert.match(css, /\.embed\{[^}]*padding-bottom:56\.25%/)
  assert.doesNotMatch(css, /aspect-ratio|inset:|gap:|clamp\(|min\(|max\(|:is\(|:where\(/)
})

test('mobile lesson markup survives wrapped tags and long broken ones', () => {
  const body = articlePage('<p\n  class="a">One</p>\nSee <a\n   href="https://example.test/a"\n   target="_blank">the\nguide</a> now\n<iframe\n  src="https://youtu.be/pQN-pnXPaVg"\n></iframe>')
  assert.match(body, /<p class="a">One<\/p>/)
  assert.match(body, /<a href="https:\/\/example\.test\/a" target="_blank">/)
  assert.match(body, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/pQN-pnXPaVg/)
  for (const part of ['<iframe ', '<iframe>', '<a ', '<p x', '</a', '<script', '<form ', '<!--', '<\n']) {
    const long = part.repeat(Math.ceil(300000 / part.length)), began = performance.now()
    isHtml(long); articlePage(long)
    assert.ok(performance.now() - began < 1500, `${JSON.stringify(part)} took ${Math.round(performance.now() - began)} ms`)
  }
})

test('mobile lessons swap an expired media link for the current one', () => {
  const file = token => `https://p.supabase.co/storage/v1/object/sign/course-media/c/u/notes.pdf?token=${token}`
  const lesson = { content: `<a href="${file('new')}">PDF</a>` }
  assert.equal(resign(file('old'), lesson), file('new'))
  assert.equal(resign('https://example.test/a?token=old', lesson), 'https://example.test/a?token=old')
  assert.equal(unsigned(lesson.content), unsigned(`<a href="${file('old')}">PDF</a>`))
})

test('mobile back leaves lessons and courses before it leaves the app', () => {
  const run = (...actions) => actions.reduce(navigate, start)
  const names = nav => nav.stack.map(entry => entry.route.name)
  const go = to => ({ type: 'go', to })
  const course = { name: 'Course', id: 'c' }, lesson = id => ({ name: 'Lesson', id: 'c', lesson: id })
  let nav = run(go('Learning'), go({ name: 'Contents', id: 'c' }), go(lesson('1')), go(lesson('2')))
  assert.deepEqual(names(nav), ['Learning', 'Contents', 'Lesson'])
  assert.equal(top(nav).lesson, '2')
  assert.equal(nav.stack[2].key, navigate(nav, go(lesson('3'))).stack[2].key)
  nav = navigate(nav, { type: 'back' })
  assert.equal(top(nav).name, 'Contents')
  nav = navigate(navigate(nav, { type: 'back' }), { type: 'back' })
  assert.deepEqual(names(nav), ['Home'])
  assert.equal(canGoBack(nav), false)
  assert.equal(canGoBack(run(go('Courses'))), true)

  // Signing in returns to the course that asked for it.
  assert.deepEqual(top(run(go('Courses'), go(course), go('Sign in'), { type: 'signedIn' })), course)
  // An expired sign-in keeps the place, and says why until the student is back in.
  nav = run(go('Learning'), go({ name: 'Contents', id: 'c' }), go(lesson('2')), { type: 'expired', notice: 'Again' })
  assert.deepEqual([top(nav), nav.notice], [lesson('2'), 'Again'])
  nav = navigate(nav, { type: 'signedIn' })
  assert.deepEqual([names(nav), top(nav), nav.notice], [['Learning', 'Contents', 'Lesson'], lesson('2'), ''])
  // Cart opened twice is one step back, and a second course is a second screen.
  assert.deepEqual(names(run(go('Cart'), go(course), go('Cart'))), ['Home', 'Cart'])
  assert.deepEqual(names(run(go(course), go({ name: 'Course', id: 'd' }))), ['Home', 'Course', 'Course'])
  // Payment lands on the course, with My Learning underneath and no way back into the payment.
  nav = run(go('Cart'), go({ name: 'Checkout', ids: ['c'] }), { type: 'reset', tab: 'Learning', routes: [{ name: 'Contents', id: 'c' }], notice: 'Paid' })
  assert.deepEqual(names(nav), ['Learning', 'Contents'])
  assert.equal(nav.notice, 'Paid')
  assert.equal(new Set(nav.stack.map(entry => entry.key)).size, 2)
})

/** A stand-in for the server's record_progress: it merges, and refuses lessons outside the course. */
function studyServer(lessons) {
  const server = { lessons, down: false, done: [], current: undefined, sent: [], loads: 0 }
  const enrollment = () => ({ courseId: 'c', progress: Math.floor(100 * server.done.length / server.lessons.length),
    completedLessons: [...server.done], currentLessonId: server.current })
  server.api = async (path, body, method) => {
    if (server.down) throw new RequestError(0, 'Offline')
    if (path === 'courses/c/full') { server.loads++; return { course: { id: 'c', sections: [{ lessons: server.lessons.map(id => ({ id })) }] } } }
    if (path === 'me/enrollments') return { enrollments: [enrollment()] }
    assert.equal(`${method} ${path}`, 'PATCH me/enrollments/c')
    server.sent.push(body)
    if (![...body.completedLessons, body.currentLessonId ?? server.lessons[0]].every(id => server.lessons.includes(id))) throw new RequestError(422, 'Could not record progress.')
    server.done = [...new Set([...server.done, ...body.completedLessons])]
    server.current = body.currentLessonId ?? server.current
    return { enrollment: enrollment() }
  }
  return server
}

test('mobile conversations open above the message list', () => {
  const go = (nav, to) => navigate(nav, { type: 'go', to })
  const list = go(start, 'Messages')
  const chat = go(list, { name: 'Chat', id: 'aisha' })
  assert.deepEqual(top(chat), { name: 'Chat', id: 'aisha' })
  assert.deepEqual(top(navigate(chat, { type: 'back' })), { name: 'Messages' })
  assert.equal(go(chat, { name: 'Chat', id: 'musa' }).stack.length, chat.stack.length + 1)
  // The same person again is the same screen.
  assert.equal(go(chat, { name: 'Chat', id: 'aisha' }).stack.length, chat.stack.length)
})

test('mobile progress survives a failed save and is sent again', async () => {
  const server = studyServer(['1', '2', '3'])
  const study = new StudySession(server.api, 'c')
  await study.load()
  server.down = true
  study.open('1'); study.complete('1'); study.open('2'); await study.save()
  assert.deepEqual(study.get().done, ['1'])
  assert.equal(study.get().unsaved, 'Offline')
  server.down = false
  study.complete('2'); await study.save()
  assert.deepEqual(server.done, ['1', '2'])
  assert.equal(server.current, '2')
  assert.equal(study.get().unsaved, '')
  assert.equal(study.get().enrollment.progress, 66)
  study.complete('3'); await study.save()
  assert.deepEqual(server.sent.at(-1).completedLessons, ['3'])
  // Progress made elsewhere, such as on the web, appears without loading the lessons again.
  server.current = '1'
  await study.renew()
  assert.equal(study.get().enrollment.currentLessonId, '1')
  assert.equal(server.loads, 1)
})

test('mobile progress saved while the course loads is not undone', async () => {
  const server = studyServer(['1', '2'])
  let release
  const study = new StudySession(async (path, body, method) => {
    const answer = await server.api(path, body, method)
    if (path === 'me/enrollments' && release === undefined) await new Promise(resolve => { release = resolve })
    return answer
  }, 'c')
  const loading = study.load()
  study.complete('1'); await study.save()
  assert.equal(study.get().enrollment.progress, 50)
  release(); await loading
  assert.deepEqual(study.get().done, ['1'])
  assert.equal(study.get().enrollment.progress, 50)
})

test('mobile progress refetches a changed course and drops lessons it no longer has', async () => {
  const server = studyServer(['1', '2'])
  const study = new StudySession(server.api, 'c')
  await study.load()
  server.lessons = ['2', '4']
  study.open('1'); study.complete('1'); study.complete('2'); await study.save()
  assert.equal(server.loads, 2)
  assert.deepEqual(server.done, ['2'])
  assert.deepEqual(study.get().done, ['2'])
  assert.equal(study.get().unsaved, '')
  // A refusal that a refetch does not explain is shown, not repeated forever.
  const refuse = async (path, body, method) => method === 'PATCH' ? Promise.reject(new RequestError(422, 'No')) : server.api(path)
  const stuck = new StudySession(refuse, 'c')
  stuck.complete('2'); await stuck.save()
  assert.equal(stuck.get().unsaved, 'No')
})

test('mobile lesson content is fetched again before its media links expire', async t => {
  t.mock.timers.enable({ apis: ['Date'] })
  const server = studyServer(['1'])
  const study = new StudySession(server.api, 'c')
  await study.load(); await study.load()
  assert.equal(server.loads, 1)
  t.mock.timers.tick(51 * 60 * 1000)
  server.down = true
  assert.equal(await study.load(), false)
  assert.equal(study.get().course.id, 'c')
  assert.equal(study.get().error, '')
  server.down = false
  await study.load()
  assert.equal(server.loads, 2)
})

test('mobile payment counts only a completed order as paid, on old and new servers', () => {
  const url = 'https://checkout.paystack.com/abc'
  const refuse = (status, details) => paymentRefusal(new RequestError(status, 'Server message', details))
  const order = { status: 'completed', items: [{ courseId: 'c' }] }
  assert.deepEqual(paymentAnswer({ order }), { kind: 'paid', courseIds: ['c'] })
  assert.deepEqual(paymentAnswer({ order: { status: 'completed' }, enrollments: [{ courseId: 'c' }] }), { kind: 'paid', courseIds: ['c'] })
  for (const extra of [{}, { publicKey: 'pk' }, { resumed: true }]) {
    assert.deepEqual(paymentAnswer({ authorizationUrl: url, reference: 'r', ...extra }), { kind: 'pay', url, reference: 'r' })
  }
  assert.equal(paymentAnswer({ authorizationUrl: 'https://evil.test/abc', reference: 'r' }).kind, 'unknown')

  // Successful status codes that are not payments. 202 keeps the reference.
  assert.deepEqual(paymentAnswer({ status: 'pending', code: 'payment_pending', reference: 'r' }), { kind: 'pending', reference: 'r' })
  for (const body of [{ order: { status: 'pending' } }, { status: 'completed' }, {}, undefined]) assert.equal(paymentAnswer(body).kind, 'pending')

  const busy = refuse(409, { code: 'payment_in_progress', reference: 'r', authorizationUrl: url })
  assert.deepEqual([busy.kind, busy.reference, busy.url], ['pending', 'r', url])
  assert.equal(refuse(409, { code: 'payment_in_progress' }).kind, 'pending')
  assert.deepEqual(refuse(409, { code: 'payment_abandoned', authorizationUrl: url }), { kind: 'unpaid', url })
  assert.equal(refuse(409, { code: 'payment_abandoned', authorizationUrl: 'https://evil.test' }).url, undefined)
  for (const code of ['payment_failed', 'payment_reversed', 'order_refunded']) assert.equal(refuse(409, { code }).kind, 'failed', code)
  // Checking again never settles a mismatch, so the student needs a way out of it.
  assert.deepEqual(refuse(400, { code: 'payment_mismatch' }), { kind: 'mismatch' })
  assert.equal(refuse(503, { code: 'payment_not_finalized' }).kind, 'pending')
  // Today's server: any unsuccessful payment is a bare 400, also a transfer that is still on its way.
  assert.deepEqual(refuse(400), { kind: 'unsure', message: 'Server message' })
  // These say nothing about the payment, so nothing is cleared.
  for (const status of [0, 401, 404, 409, 500, 502, 503]) assert.deepEqual(refuse(status), { kind: 'unknown', message: 'Server message' })
})

test('mobile payment return waits for a quiet check instead of being lost', async () => {
  const turn = inTurn(), log = []
  let release
  const slow = turn(() => new Promise(resolve => { release = () => { log.push('quiet'); resolve('quiet') } }), true)
  assert.equal(await turn(async () => 'dropped', true), undefined)
  const returned = turn(async () => { log.push('return'); return 'return' })
  assert.equal(await turn(async () => 'third'), undefined)
  assert.deepEqual(log, [])
  release()
  assert.deepEqual([await slow, await returned], ['quiet', 'return'])
  assert.deepEqual(log, ['quiet', 'return'])
  await assert.rejects(turn(async () => { throw new Error('No') }), /No/)
  assert.equal(await turn(async () => 'next', true), 'next')
})

/** A server whose answers are given by hand, and what the payment screen would show. */
function paymentScreen() {
  const calls = [], shown = []
  const api = (path, body) => new Promise((resolve, reject) => calls.push({ path, body, resolve, reject }))
  const ask = paymentChecks({ api, asking: path => shown.push(`asking ${path}`), answered: async answer => { shown.push(answer.kind) }, failed: message => shown.push(message) })
  const verify = quiet => ask('checkout/verify', () => ({ reference: 'r' }), quiet)
  /** Lets everything that is not waiting for the server finish. */
  const settle = () => new Promise(resolve => setImmediate(resolve))
  return { calls, shown, ask, verify, settle }
}
const paidOrder = { order: { status: 'completed', items: [{ courseId: 'c' }] } }
const pendingOrder = { status: 'pending', code: 'payment_pending', reference: 'r' }

test('mobile payment return during a quiet check asks once more and shows the answer', async () => {
  const { calls, shown, verify, settle } = paymentScreen()
  const quiet = verify(true), returned = verify()
  await settle()
  assert.equal(calls.length, 1)
  assert.deepEqual(shown, [])
  calls[0].resolve(pendingOrder)
  assert.equal(await quiet, 'pending')
  await settle()
  assert.equal(calls.length, 2)
  // The quiet answer itself is not shown.
  assert.deepEqual(shown, ['asking checkout/verify'])
  calls[1].resolve(paidOrder)
  assert.equal(await returned, 'paid')
  assert.deepEqual(shown, ['asking checkout/verify', 'paid'])
  // Settled: nothing is asked again.
  assert.equal(await verify(), undefined)
  assert.equal(calls.length, 2)
})

test('mobile payment asks once for two returns during a quiet check', async () => {
  const { calls, shown, verify, settle } = paymentScreen()
  const all = [verify(true), verify(), verify(), verify(true)]
  calls[0].resolve(pendingOrder)
  await settle()
  assert.equal(calls.length, 2)
  calls[1].resolve(pendingOrder)
  assert.deepEqual(await Promise.all(all), ['pending', 'pending', undefined, undefined])
  await settle()
  assert.equal(calls.length, 2)
  assert.deepEqual(shown, ['asking checkout/verify', 'pending'])
})

test('mobile payment return survives a quiet check that fails', async () => {
  const { calls, shown, verify, settle } = paymentScreen()
  const quiet = verify(true), returned = verify()
  calls[0].reject(new RequestError(0, 'Offline'))
  assert.equal(await quiet, 'unknown')
  await settle()
  calls[1].reject(new RequestError(409, 'No', { code: 'payment_failed' }))
  assert.equal(await returned, 'failed')
  assert.deepEqual(shown, ['asking checkout/verify', 'failed'])

  // Also when what fails is on the phone, such as storing the reference.
  let first = true
  const broken = paymentChecks({ api: async () => pendingOrder, asking: () => {}, failed: message => shown.push(message),
    answered: async answer => { if (first) { first = false; throw new Error('Disk full') } shown.push(answer.kind) } })
  const one = broken('checkout', () => ({})), two = broken('checkout/verify', () => ({}))
  assert.deepEqual([await one, await two], [undefined, 'pending'])
  assert.deepEqual(shown.slice(-2), ['Disk full', 'pending'])
})

test('mobile payment found by a quiet check is shown once and stops the follow-up', async () => {
  const { calls, shown, verify } = paymentScreen()
  const quiet = verify(true), returned = verify()
  calls[0].resolve(paidOrder)
  assert.deepEqual([await quiet, await returned], ['paid', undefined])
  assert.equal(calls.length, 1)
  assert.deepEqual(shown, ['paid'])
})

test('mobile support address comes from the settings when it is usable', () => {
  const read = supportEmail => supportAddress({ settings: { supportEmail } })
  assert.equal(read(' help@hama.example.com '), 'help@hama.example.com')
  for (const bad of [undefined, '', 5, 'nonsense', 'a@b.com?bcc=x@evil.test', 'a@b.com,x@evil.test', 'a@b']) assert.equal(read(bad), supportFallback)
  assert.equal(supportAddress(undefined), supportFallback)
  assert.equal(supportLink('a@b.com', 'HMA-1'), `mailto:a@b.com?subject=${encodeURIComponent('Biyan kuɗi HMA-1')}`)
})

/** AsyncStorage for the tests. It answers later, as the real one does. */
function phoneStorage() {
  const data = new Map()
  const later = () => new Promise(resolve => setImmediate(resolve))
  return { data, async getItem(key) { await later(); return data.get(key) ?? null }, async setItem(key, value) { await later(); data.set(key, value) },
    async removeItem(key) { await later(); data.delete(key) } }
}
const settled = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)) }

test('mobile finished lessons outlive the app and are sent at the next start', async () => {
  const phone = phoneStorage(), server = studyServer(['1', '2', '3'])
  server.down = true
  const before = new StudySession(server.api, 'c', new ProgressStore(phone, 'amina'))
  before.complete('1'); before.complete('2')
  await settled()
  assert.deepEqual(JSON.parse(phone.data.get('hama.progress.amina')), { c: ['1', '2'] })

  // The app was closed. Another lesson is finished before the old ones have been read back.
  const api = (...request) => server.api(...request)
  keepProgress(api, new ProgressStore(phone, 'amina'))
  const after = studySession(api, 'c')
  after.complete('3')
  await settled()
  assert.deepEqual([...after.get().done].sort(), ['1', '2', '3'])
  assert.deepEqual(JSON.parse(phone.data.get('hama.progress.amina')).c.sort(), ['1', '2', '3'])
  server.down = false
  await sendProgress(api); await settled()
  assert.deepEqual(server.done.sort(), ['1', '2', '3'])
  assert.equal(phone.data.size, 0)
  const sent = server.sent.length
  await sendProgress(api)
  assert.equal(server.sent.length, sent)
})

test('mobile sends waiting lessons of a course that has not been opened', async () => {
  const phone = phoneStorage(), server = studyServer(['1', '2'])
  phone.data.set('hama.progress.amina', JSON.stringify({ c: ['2'] }))
  phone.data.set('hama.progress.bello', JSON.stringify({ c: ['1'] }))
  const api = (...request) => server.api(...request)
  await sendProgress(api)
  assert.deepEqual(server.sent, [])
  keepProgress(api, new ProgressStore(phone, 'amina'))
  await sendProgress(api); await settled()
  assert.deepEqual(server.done, ['2'])
  assert.deepEqual([...phone.data.keys()], ['hama.progress.bello'])
})

test('mobile forgets waiting lessons that the course no longer has', async () => {
  const phone = phoneStorage(), server = studyServer(['1'])
  phone.data.set('hama.progress.amina', JSON.stringify({ c: ['gone', '1'] }))
  await new StudySession(server.api, 'c', new ProgressStore(phone, 'amina')).save()
  await settled()
  assert.deepEqual(server.done, ['1'])
  assert.equal(phone.data.size, 0)
})

test('mobile waiting lessons are kept apart by course and cleared by signing out', async () => {
  const phone = phoneStorage(), store = new ProgressStore(phone, 'amina')
  await Promise.all([store.write('a', ['1']), store.write('b', ['2'])])
  assert.deepEqual(await store.courses(), ['a', 'b'])
  await store.write('a', [])
  assert.deepEqual(await store.courses(), ['b'])
  const late = store.write('b', ['2', '3'])
  await store.clear(); await late
  // A save that ends after signing out brings nothing back.
  await store.write('b', ['4'])
  assert.equal(phone.data.size, 0)

  for (const bad of ['not json', 'null', '[]', '{"c":"x"}', '{"c":[1,"2"]}']) {
    phone.data.set('hama.progress.amina', bad)
    assert.deepEqual(await new ProgressStore(phone, 'amina').read('c'), bad.includes('"2"') ? ['2'] : [], bad)
  }
  // A phone that cannot store anything still sends.
  const server = studyServer(['1']), fail = async () => { throw new Error('Disk full') }
  const study = new StudySession(server.api, 'c', new ProgressStore({ getItem: fail, setItem: fail, removeItem: fail }, 'amina'))
  study.complete('1'); await study.save(); await settled()
  assert.deepEqual(server.done, ['1'])
})

/** A server that counts requests and refuses to save. `full` is its answer to loading the course. */
function refusing(full, refusal = 422) {
  const server = studyServer(['1', '2']), calls = []
  const api = async (path, body, method) => {
    calls.push(method === 'PATCH' ? 'PATCH' : path)
    if (method === 'PATCH') throw new RequestError(refusal, 'No')
    if (path === 'courses/c/full' && full !== 200) throw new RequestError(full, 'No')
    return server.api(path)
  }
  return { api, calls }
}

test('mobile stops sending lessons of a course that the student has lost', async () => {
  for (const status of [403, 404]) {
    const phone = phoneStorage(), { api, calls } = refusing(status)
    phone.data.set('hama.progress.amina', JSON.stringify({ c: ['1'] }))
    keepProgress(api, new ProgressStore(phone, 'amina'))
    const study = studySession(api, 'c')
    study.open('2')
    await study.save(); await settled()
    assert.deepEqual([study.get().closed, study.get().unsaved, study.get().done, study.waiting], [true, '', [], false])
    assert.equal(phone.data.size, 0)
    const count = calls.length
    for (let i = 0; i < 5; i++) await sendProgress(api, true)
    assert.equal(calls.length, count)
  }
  // Bought again: the course on this phone opens without the old refusal.
  let mine = [{ courseId: 'c', completedLessons: [] }]
  const again = new StudySession(async (path, body) => {
    if (body || (path !== 'me/enrollments' && !mine.length)) throw Object.assign(new Error('No'), { status: body ? 422 : 403 })
    return path === 'me/enrollments' ? { enrollments: mine } : { course: { sections: [] } }
  }, 'c')
  await again.load(); mine = []
  again.complete('1'); await again.save(); await again.renew()
  assert.equal(again.get().closed, true)
  mine = [{ courseId: 'c', completedLessons: [] }]
  await again.renew()
  assert.equal(again.get().closed, false)
  // The server being down says nothing about the enrollment.
  const phone = phoneStorage(), { api } = refusing(500)
  const study = new StudySession(api, 'c', new ProgressStore(phone, 'amina'))
  study.complete('1'); await study.save(); await settled()
  assert.deepEqual([study.get().closed, study.get().unsaved, study.waiting, phone.data.size], [false, 'No', true, 1])
})

test('mobile waits longer after each refused save, but not when offline or asked', async t => {
  t.mock.timers.enable({ apis: ['Date'] })
  const { api, calls } = refusing(200, 500)
  const study = studySession(api, 'c')
  study.complete('1'); await study.save()
  // An automatic try every minute for two hours.
  for (let i = 0; i < 120; i++) { t.mock.timers.tick(60000); await sendProgress(api) }
  assert.equal(calls.length, 1 + 6)
  await study.save()
  assert.equal(calls.length, 8)

  const server = studyServer(['1']), offline = (...request) => server.api(...request)
  server.down = true
  const waiting = studySession(offline, 'c')
  waiting.complete('1'); await waiting.save()
  server.down = false
  await sendProgress(offline)
  assert.deepEqual(server.done, ['1'])
})

test('mobile signing out sends finished lessons first and tells what is left', async () => {
  const phone = phoneStorage(), server = studyServer(['1', '2'])
  phone.data.set('hama.progress.amina', JSON.stringify({ c: ['1'] }))
  const api = (...request) => server.api(...request)
  keepProgress(api, new ProgressStore(phone, 'amina'))
  server.down = true
  assert.equal(await unsentProgress(api), true)
  server.down = false
  assert.equal(await unsentProgress(api), false)
  assert.deepEqual(server.done, ['1'])
  assert.equal(await unsentProgress(() => assert.fail('Nothing to send')), false)
  // No answer: the student is asked instead of waiting.
  const silent = () => new Promise(() => {})
  studySession(silent, 'c').complete('1')
  assert.equal(await unsentProgress(silent, 5), true)
})

test('mobile wording has the same keys and parameters in both languages', t => {
  const names = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
  assert.deepEqual(Object.keys(ha), Object.keys(en))
  for (const key of Object.keys(en)) {
    assert.ok(en[key].trim() && ha[key].trim(), key)
    assert.deepEqual(names(ha[key]), names(en[key]), key)
    const params = Object.fromEntries(names(en[key]).map(name => [name, '7']))
    for (const next of ['en', 'ha']) { setLanguage(next); assert.doesNotMatch(say(key, params), /[{}]|undefined/, `${next} ${key}`) }
  }
  t.after(() => setLanguage('ha'))
  // Text from a course is not read as a parameter or as a replacement pattern.
  assert.equal(say('lesson.start', { title: "$& {title} $'" }), "Fara: $& {title} $'")
})

test('mobile warnings against paying twice are in both languages', () => {
  for (const key of ['pay.help.pending', 'pay.help.unsure', 'pay.help.unknown', 'pay.restartText']) {
    assert.match(en[key], /do not pay again/i, key)
    assert.match(ha[key], /kada ka sake biya/i, key)
  }
  for (const key of ['pay.help.unpaid', 'pay.help.mismatch', 'pay.reversed', 'pay.failed']) assert.match(ha[key], /ba a yi maka rijista ba/i, key)
})

test('mobile starts in the chosen language, then English on an English phone, then Hausa', () => {
  assert.equal(language(), 'ha')
  assert.equal(pickLanguage(null, 'en-US'), 'en')
  assert.equal(pickLanguage(null, 'en_NG'), 'en')
  assert.equal(pickLanguage('ha', 'en-US'), 'ha')
  assert.equal(pickLanguage('en', 'ha-NG'), 'en')
  for (const device of ['ha-NG', 'ha_NG', 'fr-FR', 'yo', 'yo_NG', 'ig_NG', 'pcm_NG', 'ff_NG', 'kr_NG', '', undefined]) assert.equal(pickLanguage(null, device), 'ha', device)
  assert.equal(pickLanguage('nonsense', 'en-GB'), 'en')
  // Android skips languages that the app does not declare, and would report the next one, which is often English.
  const { locales } = JSON.parse(readFileSync(new URL('../mobile-app/app.json', import.meta.url), 'utf8')).expo
  for (const code of ['ha', 'yo', 'ig', 'pcm', 'ff', 'kr']) assert.ok(JSON.parse(readFileSync(new URL(`../mobile-app/${locales[code]}`, import.meta.url), 'utf8')).android.app_name, code)
  assert.equal('en' in locales, false)
  let changes = 0
  const stop = subscribeLanguage(() => changes++)
  setLanguage('en'); stop(); setLanguage('ha')
  assert.equal(changes, 1)
})

test('mobile words, amounts and times follow the language', t => {
  assert.deepEqual([money(0), minutes(5), minutes(60), minutes(80), minutes(0)], ['Kyauta', 'minti 5', 'awa 1', 'awa 1 da minti 20', ''])
  assert.deepEqual([known('level', 'Beginner'), known('role', 'student'), known('order', 'refunded'), known('role', 'support'), known('level')],
    ['Mafari', 'Ɗalibi', 'An maido kuɗi', 'support', ''])
  assert.deepEqual([money(10000), money(1999.6)], ['₦10,000', '₦2,000'])
  // A message on screen follows a change of language, except for the server's own text.
  const limited = new RequestError(429, { key: 'network.rateLimited', params: { minutes: 2 } })
  assert.equal(limited.message, 'Ka gwada sau da yawa. Ka sake gwadawa bayan minti 2.')
  setLanguage('en')
  assert.equal(worded(limited.wording), 'Too many attempts. Try again in 2 min.')
  assert.equal(worded(new RequestError(400, 'Server message').wording), 'Server message')
  setLanguage('ha')
  assert.equal(paymentRefusal(new RequestError(409, 'x', { code: 'payment_failed' })).message, ha['pay.failed'])
  assert.match(articlePage('<iframe src="https://evil.test"></iframe>'), /Buɗe wannan a burauzarka/)
  inEnglish(t)
  assert.deepEqual([money(0), minutes(80)], ['Free', '1 h 20 min'])
  const evening = new Date(2026, 11, 5, 17, 4)
  assert.deepEqual([date(evening), dateTime(evening), dateTime('nonsense')], ['5 December 2026', '5 December 2026, 17:04', ''])
  setLanguage('ha')
  assert.equal(dateTime(evening.toISOString()), '5 Disamba 2026, 17:04')
})

test('mobile explains rate limits in minutes', async t => {
  inEnglish(t)
  assert.deepEqual(['61', '5', new Date(Date.now() + 590000).toUTCString(), 'soon', null].map(waitMinutes), [2, 1, 10, 0, 0])
  const replies = [
    Response.json({ error: 'Too many attempts.', code: 'RATE_LIMITED' }, { status: 429, headers: { 'Retry-After': '840' } }),
    Response.json({ error: 'Wait one minute before resending.' }, { status: 429 })
  ]
  t.mock.method(globalThis, 'fetch', async () => replies.shift())
  await assert.rejects(client()('login', {}), e => e.details.code === 'RATE_LIMITED' && e.message === 'Too many attempts. Try again in 14 min.')
  await assert.rejects(client()('resend-confirmation', {}), e => e.message === 'Wait one minute before resending.')
})

test('mobile answers in progress outlive the app and an expired sign-in, for one student only', async () => {
  const saved = new Map()
  const phone = { getItem: async k => saved.get(k) ?? null, setItem: async (k, v) => { saved.set(k, v) }, removeItem: async k => { saved.delete(k) } }
  const store = new AnswerStore(phone, 'amina')
  await Promise.all(['a', 'ab', 'abc'].map(q => store.keep('one', { q })))
  await store.keep('two', { q: ['0', '1'] })
  const later = new AnswerStore(phone, 'amina')
  assert.deepEqual([await later.read('one'), await later.read('two'), await later.read('three')], [{ q: 'abc' }, { q: ['0', '1'] }, {}])
  assert.deepEqual(await new AnswerStore(phone, 'musa').read('one'), {})
  await later.drop('one')
  assert.deepEqual([await later.read('one'), await later.read('two')], [{}, { q: ['0', '1'] }])
  await later.drop('two')
  assert.equal(saved.size, 0)
  await later.keep('one', { q: 'a' })
  await later.clear()
  assert.equal(saved.size, 0)
  saved.set('hama.answers.amina', '[broken')
  assert.deepEqual(await later.read('one'), {})
})

test('mobile gives up only an attempt that the server has closed', async t => {
  const codes = ['attempt_expired', 'attempts_used', 'attempt_not_started', 'other']
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'x', code: codes.shift() }, { status: 409 }))
  const seen = []
  while (codes.length) await client('s')('me/assessments/a/attempt', {}).catch(e => seen.push(attemptOver(e)))
  assert.deepEqual(seen, ['quiz.expired', 'quiz.over', 'quiz.over', undefined])
  assert.equal(attemptOver(new RequestError(0, { key: 'network.offline' })), undefined)
  assert.deepEqual([secondsLeft(61000, 0), secondsLeft(1, 0), secondsLeft(0, 5000)], [61, 1, 0])
})

test('mobile tells of an attempt that ran out, until the next one starts', () => {
  assert.equal(timeoutNote({ timedOut: { score: 50, scored: true }, attempt: null }), 'quiz.fromDraft')
  assert.equal(timeoutNote({ timedOut: { score: null, scored: false }, attempt: null }), 'quiz.expired')
  assert.equal(timeoutNote({ timedOut: { score: 50, scored: true }, attempt: { id: 'next' } }), undefined)
  assert.deepEqual([timeoutNote({ timedOut: null }), timeoutNote({})], [undefined, undefined])
})

test('mobile catalogue pages join without repeats and stop at the end', () => {
  const page = (ids, hasMore) => ({ courses: ids.map(id => ({ id })), hasMore })
  const ids = r => r.courses.map(c => c.id).join('')
  const next = joinPages(page(['a', 'b']).courses, page(['b', 'c'], true))
  assert.deepEqual([ids(next), next.hasMore], ['abc', true])
  assert.equal(joinPages(next.courses, page(['c'], true)).hasMore, false, 'nothing new')
  assert.equal(joinPages([], page(['a'])).hasMore, false, 'an older server')
})

test('mobile earnings of zero are an amount, not a free course', () => {
  assert.deepEqual([naira(0), naira(1999.6), money(0)], ['₦0', '₦2,000', 'Kyauta'])
  assert.doesNotMatch(ha['notice.announcements'], /kwas/)
})

test('an older server without pages is asked for the whole catalogue', async () => {
  const asked = []
  const api = reply => pagedCatalogue(async path => { asked.push(path); return reply(path) })
  const old = await api(path => ({ courses: path.includes('limit') ? [1] : [1, 2] }))('courses?limit=20&search=a')
  assert.deepEqual([old.courses, asked.splice(0)], [[1, 2], ['courses?limit=20&search=a', 'courses?search=a']])
  await api(() => ({ courses: [1], total: 30, hasMore: true }))('courses?limit=20&search=a')
  assert.equal(asked.length, 1)
})
