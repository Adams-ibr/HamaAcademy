// Real handlers against the real schema: PostgREST calls are answered by PGlite,
// SMTP and Paystack by in-memory servers. No network access is granted or needed.
//   deno test --allow-env --allow-read --node-modules-dir=none --no-lock tests/*.test.ts
import { PGlite } from 'npm:@electric-sql/pglite@0.6.4'
import { pgcrypto } from 'npm:@electric-sql/pglite@0.6.4/contrib/pgcrypto'

const HOST = 'https://project.supabase.co' // never contacted: fetch is replaced below
Deno.env.set('SUPABASE_URL', HOST)
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test-only')
Deno.env.set('SMTP_PASS', 'test-only')
Deno.env.set('PAYSTACK_SECRET_KEY', 'test-only')
Deno.env.set('FRONTEND_URL', 'https://academy.test')
Deno.env.delete('RESEND_API_KEY')
Deno.env.delete('ASSESSMENT_START_REQUIRED')
const { handleRequest } = await import('../supabase/functions/auth/router.ts')
const { hashPassword, sha256Hex, throttleKey } = await import('../supabase/functions/auth/identity.ts')

const db = new PGlite({ extensions: { pgcrypto } })
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
  create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
`)
await db.exec(await Deno.readTextFile('schema.sql'))
for (const file of [...Deno.readDirSync('supabase/migrations')].map(f => f.name).sort()) {
  await db.exec(await Deno.readTextFile(`supabase/migrations/${file}`))
}
await db.exec('set role service_role')

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>
const rows = async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows
let brokenTable = ''
const databaseErrors: string[] = [] // invalid text for a type, such as a malformed UUID
let beforePatch: (() => Promise<unknown>) | undefined
let beforeCourseWrite: (() => Promise<unknown>) | undefined

/** An or=(...) list, split the way PostgREST does: a quoted value is one token, and * means %. */
function anyOf(list: string, bind: (v: unknown) => string): string {
  const inner = list.replace(/^\(|\)$/g, '')
  const term = /(\w+)\.(\w+)\.(?:"((?:[^"\\]|\\.)*)"|([^,()"]*))(?:,|$)/sy
  const terms: string[] = []
  while (term.lastIndex < inner.length) {
    const m = term.exec(inner)
    if (!m) throw Object.assign(new Error('failed to parse logic tree'), { code: 'PGRST100' })
    const value = m[3] === undefined ? m[4] : m[3].replace(/\\(.)/gs, '$1')
    terms.push(m[2] === 'ilike' ? `${m[1]}::text ilike ${bind(value.replaceAll('*', '%'))}` : `${m[1]}::text = ${bind(value)}`)
  }
  return `(${terms.join(' or ')})`
}

/** The subset of PostgREST these handlers use. Embedded relations are dropped, except order_items. */
async function rest(req: Request, url: URL): Promise<Response> {
  const name = url.pathname.split('/').at(-1)!
  const params: unknown[] = []
  const bind = (v: unknown) => `$${params.push(v)}`
  const pack = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v
  try {
    if (name === brokenTable) throw Object.assign(new Error('secret table detail'), { code: 'XX000' })
    if (req.method === 'PATCH' && name === 'profiles') { const race = beforePatch; beforePatch = undefined; await race?.() }
    if (['POST', 'PATCH'].includes(req.method) && name === 'courses') { const race = beforeCourseWrite; beforeCourseWrite = undefined; await race?.() }
    const body: Row = ['POST', 'PATCH'].includes(req.method) ? await req.json() : {}
    if (url.pathname.includes('/rpc/')) {
      const args = Object.entries(body).map(([k, v]) => `${k} => ${bind(pack(v))}`)
      const { r } = (await rows(`select to_jsonb(${name}(${args})) as r`, params))[0]
      return r === null ? new Response(null, { status: 204 }) : Response.json(r)
    }
    const where: string[] = []
    let tail = ''
    for (const [key, value] of url.searchParams) {
      if (['select', 'columns'].includes(key)) continue
      if (key === 'or') { where.push(anyOf(value, bind)); continue }
      if (key === 'order') { tail += ' order by ' + value.split(',').map(o => o.replace('.', ' ')).join(); continue }
      if (key === 'limit' || key === 'offset') { tail += ` ${key} ${Number(value)}`; continue }
      const [, op, operand] = /^(\w+)\.(.*)$/s.exec(value)!
      if (op === 'in') where.push(`${key}::text = any(${bind(operand.slice(1, -1).split(',').map(v => v.replace(/^"|"$/g, '')))})`)
      else if (op === 'ilike') where.push(`${key} ilike ${bind(operand.replaceAll('*', '%'))}`)
      else where.push(`${key} ${({ eq: '=', neq: '<>', gt: '>' } as Row)[op]} ${bind(operand)}`)
    }
    const filter = where.length ? ` where ${where.join(' and ')}` : ''
    const fields = Object.keys(body)
    const sql = {
      GET: () => `select * from ${name}${filter}${tail}`,
      HEAD: () => `select * from ${name}${filter}`,
      DELETE: () => `delete from ${name}${filter} returning *`,
      PATCH: () => `update ${name} set ${fields.map(f => `${f}=${bind(pack(body[f]))}`)}${filter} returning *`,
      POST: () => `insert into ${name}(${fields}) values(${fields.map(f => bind(pack(body[f])))}) returning *`
    }[req.method]!()
    const found = await rows(sql, params)
    if (name === 'orders' && url.searchParams.get('select')?.includes('order_items')) {
      for (const order of found) order.order_items = await rows('select * from order_items where order_id=$1', [order.id])
    }
    const counted = tail && req.headers.get('prefer')?.includes('count=exact')
    const total = counted ? (await rows(`select count(*)::int as n from ${name}${filter}`, params))[0].n : found.length
    const headers = { 'content-range': `*/${total}` }
    if (Number(url.searchParams.get('offset') ?? 0) > total) {
      return Response.json({ code: 'PGRST103', message: 'Requested range not satisfiable' }, { status: 416, headers })
    }
    if (req.method === 'HEAD') return new Response(null, { headers })
    if (req.headers.get('accept')?.includes('pgrst.object')) {
      return found.length === 1 ? Response.json(found[0])
        : Response.json({ code: 'PGRST116', message: 'rows', details: `The result contains ${found.length} rows` }, { status: 406 })
    }
    return Response.json(found, { headers })
  } catch (e) {
    const { code, message, detail } = e as { code?: string; message: string; detail?: string }
    if (code === '22P02') databaseErrors.push(message)
    return Response.json({ code, message, details: detail }, { status: 400 })
  }
}

/** Every payment succeeds and every refund is accepted. */
const charges = new Map<string, Row>()
let refundReply: (() => Response) | undefined
async function paystack(url: URL, req: Request): Promise<Response> {
  if (url.pathname === '/transaction/initialize') {
    const { reference, amount, currency } = await req.json()
    charges.set(reference, { status: 'success', reference, amount, currency })
    return Response.json({ status: true, data: { authorization_url: `https://checkout.paystack.com/${reference}` } })
  }
  if (url.pathname === '/refund') return refundReply?.() ?? Response.json({ status: true })
  return Response.json({ status: true, data: charges.get(url.pathname.split('/').at(-1)!) })
}

const resendMail: { to: string; subject: string; token: string }[] = []
let resendDown = false
const storageRequests: { method: string; path: string; body: string }[] = []

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const req = new Request(input, init)
  const url = new URL(req.url)
  if (url.origin === 'https://api.paystack.co') return paystack(url, req)
  if (url.origin === 'https://api.resend.com') {
    if (resendDown) return Response.json({ message: 'secret resend detail' }, { status: 500 })
    const body = await req.json()
    const text = String(body.text ?? '')
    resendMail.push({ to: body.to?.[0], subject: body.subject, token: /token=(\w+)/.exec(text)?.[1] ?? '' })
    return Response.json({ id: 'email-1' })
  }
  if (url.origin !== HOST) throw new Error(`Unexpected request to ${url.origin}`)
  if (url.pathname.startsWith('/storage/v1/object/sign/')) {
    const { paths } = await req.json()
    if (!paths) return Response.json({ signedURL: url.pathname.replace('/storage/v1', '') + '?token=fresh' })
    return Response.json(paths.map((path: string) => ({ path, signedURL: `/object/sign/course-media/${path}?token=fresh`, error: null })))
  }
  if (url.pathname.startsWith('/storage/v1/')) {
    const body = req.method === 'DELETE' ? await req.clone().text().catch(() => '') : ''
    storageRequests.push({ method: req.method, path: url.pathname, body })
    return Response.json(req.method === 'DELETE' ? [] : { Key: 'ok', name: 'ok' })
  }
  return rest(req, url)
}) as typeof fetch

const mail: { to: string; token: string; subject: string }[] = []
let mailDown = false
Object.defineProperty(Deno, 'connectTls', { value: () => {
  if (mailDown) return Promise.reject(new Error('secret smtp detail'))
  let reply = '220 hi\r\n', to = '', data = false
  return Promise.resolve({
    read(into: Uint8Array) { const b = new TextEncoder().encode(reply); reply = ''; into.set(b); return Promise.resolve(b.length) },
    write(bytes: Uint8Array) {
      const text = new TextDecoder().decode(bytes)
      if (data) {
        mail.push({ to, subject: /Subject: (.*)\r/.exec(text)![1], token: /token=(\w+)/.exec(text)![1] })
        data = false; reply = '250 ok\r\n'
      } else if (text.startsWith('AUTH')) reply = '334 go\r\n'
      else if (text.startsWith('DATA')) { data = true; reply = '354 go\r\n' }
      else if (/^(EHLO|MAIL|RCPT|QUIT)/.test(text)) { to = /RCPT TO:<(.*)>/.exec(text)?.[1] ?? to; reply = '250 ok\r\n' }
      else reply = '235 ok\r\n'
      return Promise.resolve(bytes.length)
    },
    close() {}
  })
} })

function equal(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  }
}
async function call(method: string, path: string, body?: unknown, opts: { token?: string; ip?: string } = {}) {
  const headers = new Headers({ 'x-forwarded-for': `${opts.ip ?? '198.51.100.1'}, 10.0.0.1` })
  if (opts.token) headers.set('authorization', `Bearer ${opts.token}`)
  const res = await handleRequest(new Request(`${HOST}/auth${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }))
  const text = await res.text()
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Row, retry: Number(res.headers.get('Retry-After')) }
}
const PASSWORD = 'correct-horse'
const hash = await hashPassword(PASSWORD)
async function person(role: string, extra: Row = {}) {
  const row: Row = { name: role, email: `${crypto.randomUUID()}@x.co`, role, password_hash: hash, email_confirmed: true, ...extra }
  const keys = Object.keys(row)
  const [p] = await rows(`insert into profiles(${keys}) values(${keys.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(row))
  const token = crypto.randomUUID()
  await rows('insert into user_sessions(user_id,token_hash) values($1,$2)', [p.id, await sha256Hex(token)])
  return { id: p.id as string, email: row.email as string, token }
}
const profile = async (email: string) => (await rows('select * from profiles where email=$1', [email]))[0]
const login = (email: string, password: string, ip?: string) => call('POST', '/login', { email, password }, { ip })
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false })

const admin = await person('admin')
const teacher = await person('instructor')
const [category] = await rows("insert into categories(name,slug) values('C','c') returning id")

test('registration always creates a student and is limited per address', async () => {
  for (const role of ['instructor', 'admin', undefined]) {
    const email = `${crypto.randomUUID()}@x.co`
    const r = await call('POST', '/register', { ageGroup: 'adult', name: 'N', email, password: PASSWORD, role }, { ip: '203.0.113.50' })
    equal([r.status, r.body.user.role, (await profile(email)).role], [201, 'student', 'student'], `role ${role}`)
  }
  let last
  for (let i = 0; i < 58; i++) last = await call('POST', '/register', { ageGroup: 'adult', name: 'N', email: teacher.email, password: PASSWORD }, { ip: '203.0.113.50' })
  equal([last!.status, last!.retry > 0], [429, true], 'over the limit')
  equal((await call('POST', '/register', { ageGroup: 'adult', name: 'N', email: teacher.email, password: PASSWORD }, { ip: '203.0.113.51' })).status, 409, 'other address')
})

test('failed delivery at registration can be retried at once; the cooldown answer is identical', async () => {
  const body = { name: 'N', email: 'retry@x.co', password: PASSWORD }
  mailDown = true
  const failed = await call('POST', '/register', { ...body, ageGroup: 'adult' })
  mailDown = false
  equal([failed.status, failed.body.code, JSON.stringify(failed.body).includes('secret')], [503, 'EMAIL_FAILED', false], 'delivery failure')
  mail.length = 0
  const first = await call('POST', '/resend-confirmation', body)
  const second = await call('POST', '/resend-confirmation', body)
  equal([first.status, second, mail.length], [200, first, 1], 'resend')
  equal((await call('POST', '/verify-email', { token: mail[0].token })).status, 200, 'verify')
  equal((await login(body.email, PASSWORD)).status, 200, 'login')
})

test('guessing is blocked per address and email; the owner elsewhere still signs in', async () => {
  const { email } = await person('student')
  const parallel = await Promise.all(Array.from({ length: 14 }, () => login(email, 'wrong', '203.0.113.1')))
  equal(parallel.map(r => r.status).sort().join(), [...Array(10).fill(401), ...Array(4).fill(429)].join(), 'parallel guesses')
  const blocked = await login(email, PASSWORD, '203.0.113.1')
  equal([blocked.status, blocked.body.code, blocked.retry > 0 && blocked.retry <= 900], [429, 'RATE_LIMITED', true], 'blocked')
  equal((await login(email, PASSWORD, '203.0.113.2')).status, 200, 'owner')
  for (let i = 0; i < 12; i++) equal((await login(email, PASSWORD, '203.0.113.3')).status, 200, 'successes do not count')
  const junk = await Promise.all(Array.from({ length: 12 }, () => login(teacher.email, 'wrong', 'x')))
  equal(junk.filter(r => r.status === 429).length, 2, 'a malformed first hop does not lift the limit')
  const unknown = await Promise.all(Array.from({ length: 11 }, () => login('nobody@x.co', 'wrong', '203.0.113.4')))
  equal(unknown.filter(r => r.status === 429).length, 1, 'unknown emails behave the same')
})

test('resend cannot be used to keep guessing after sign-in refuses', async () => {
  const { email } = await person('student', { email_confirmed: false })
  const statuses = []
  for (let i = 0; i < 12; i++) {
    statuses.push((await call('POST', '/resend-confirmation', { email, password: 'wrong' }, { ip: '203.0.113.9' })).status)
    statuses.push((await login(email, 'wrong', '203.0.113.9')).status)
  }
  equal(statuses, [...Array(5).fill([400, 401]).flat(), ...Array(14).fill(429)], 'one shared limit')
  equal((await login(email, PASSWORD)).status, 403, 'state shown only with the right password')
  const disabled = await person('student', { is_active: false })
  equal([(await login(disabled.email, 'wrong')).status, (await login(disabled.email, PASSWORD)).status], [401, 403], 'disabled')
})

test('a stolen session cannot be used to guess the password', async () => {
  const user = await person('student')
  const session = { token: user.token, ip: '203.0.113.20' }
  const tries = []
  for (let i = 0; i < 6; i++) {
    tries.push((await call('POST', '/change-password', { currentPassword: 'wrong', newPassword: PASSWORD }, session)).status)
    tries.push((await call('POST', '/me/email', { newEmail: 'z@y.co', password: 'wrong' }, session)).status)
  }
  equal(tries, [...Array(10).fill(400), 429, 429], 'shared limit')
  equal((await call('POST', '/change-password', { currentPassword: PASSWORD, newPassword: 'another-one' }, { ...session, ip: '203.0.113.21' })).status, 200, 'owner')
})

test('a mail outage does not use up the hourly allowance', async () => {
  const body = { name: 'N', email: 'outage@x.co', password: PASSWORD }
  const user = await person('student')
  mailDown = true
  equal((await call('POST', '/register', { ...body, ageGroup: 'adult' })).status, 503, 'register')
  for (let i = 0; i < 6; i++) {
    equal((await call('POST', '/resend-confirmation', body)).status, 503, 'resend')
    await call('POST', '/forgot-password', { email: user.email })
    equal((await call('POST', '/me/email', { newEmail: 'moved@x.co', password: PASSWORD }, user)).status, 503, 'change')
  }
  mailDown = false
  mail.length = 0
  await call('POST', '/resend-confirmation', body)
  await call('POST', '/forgot-password', { email: user.email })
  await call('POST', '/me/email', { newEmail: 'moved@x.co', password: PASSWORD }, user)
  equal(mail.map(m => m.to), [body.email, user.email, 'moved@x.co'], 'delivered once mail is back')
})

test('repeated reset requests keep the first link working and never reveal accounts', async () => {
  const { email } = await person('student')
  mail.length = 0
  const first = await call('POST', '/forgot-password', { email })
  const second = await call('POST', '/forgot-password', { email })
  const nobody = await call('POST', '/forgot-password', { email: 'nobody@x.co' })
  equal([first.status, second, nobody, mail.length], [200, first, first, 1], 'responses')
  equal((await call('POST', '/reset-password', { token: mail[0].token, password: 'new-password' })).status, 200, 'reset')
  await call('POST', '/forgot-password', { email })
  equal(mail.length, 2, 'a new link can be requested right after using one')
})

test('an email change takes effect only when the new address is verified', async () => {
  const user = await person('student')
  const next = `${crypto.randomUUID()}@x.co`
  mail.length = 0
  const r = await call('POST', '/me/email', { newEmail: next, password: PASSWORD }, user)
  equal([r.status, r.body.email, r.body.pendingEmail, mail[0].to], [200, user.email, next, next], 'request')
  equal([!!await profile(user.email), await profile(next)], [true, undefined], 'unchanged until verified')
  equal((await call('POST', '/me/email', { newEmail: next, password: PASSWORD }, user)).status, 429, 'cooldown')
  equal((await call('POST', '/verify-email', { token: mail[0].token })).status, 200, 'verify')
  equal([(await profile(next)).id, (await profile(next)).pending_email], [user.id, null], 'swapped')

  const strangers = []
  const busy = await person('student')
  for (let i = 0; i < 6; i++) strangers.push((await call('POST', '/me/email', { newEmail: `s${i}@y.co`, password: PASSWORD }, busy)).status)
  equal(strangers, [200, 200, 200, 200, 200, 429], 'per account limit')

  const taken = `${crypto.randomUUID()}@x.co`
  mail.length = 0
  await call('POST', '/me/email', { newEmail: taken, password: PASSWORD }, user)
  await person('student', { email: taken })
  equal((await call('POST', '/verify-email', { token: mail[0].token })).status, 409, 'taken meanwhile')
})

test('creating an instructor never uses a default password or takes over an account', async () => {
  const create = (email: string, extra = {}) => call('POST', '/admin/instructors', { name: 'I', email, ...extra }, admin)
  mail.length = 0
  let r = await create('new@x.co')
  equal([r.status, r.body.setupEmailSent, mail[0].to, mail[0].subject.startsWith('Set your')], [200, true, 'new@x.co', true], 'setup mail')
  equal((await login('new@x.co', 'Password123!')).status, 401, 'old default')
  equal((await call('POST', '/reset-password', { token: mail[0].token, password: PASSWORD })).status, 200, 'choose password')
  equal((await login('new@x.co', PASSWORD)).status, 200, 'sign in')

  mailDown = true
  r = await create('nomail@x.co')
  mailDown = false
  equal([r.status, r.body.setupEmailSent], [200, false], 'mail down')
  r = await create('given@x.co', { password: PASSWORD })
  equal([r.status, (await login('given@x.co', PASSWORD)).status], [200, 200], 'explicit password')

  for (const [role, extra] of [['admin', {}], ['support', {}], ['instructor', {}], ['student', { is_active: false }], ['admin', { email_confirmed: false }]] as const) {
    const p = await person(role, extra)
    const before = await profile(p.email)
    equal([(await create(p.email)).status, await profile(p.email)], [409, before], `${role} ${JSON.stringify(extra)}`)
  }

  const squatted = await person('student', { email_confirmed: false })
  mail.length = 0
  r = await create(squatted.email, { password: 'admin-chosen' })
  equal([r.body.setupEmailSent, r.body.instructor.role, mail.length], [true, 'instructor', 1], 'unconfirmed')
  equal((await call('GET', '/me', undefined, squatted)).status, 401, 'old session')
  equal([(await login(squatted.email, PASSWORD)).status, (await login(squatted.email, 'admin-chosen')).status], [401, 401], 'old passwords')
  equal((await call('POST', '/reset-password', { token: mail[0].token, password: PASSWORD })).status, 200, 'owner takes over')

  const student = await person('student')
  mail.length = 0
  r = await create(student.email)
  equal([r.body.promoted, r.body.setupEmailSent, r.body.instructor.id, r.body.instructor.role], [true, true, student.id, 'instructor'], 'promoted in place')
  equal([(await login(student.email, PASSWORD)).status, (await call('GET', '/me', undefined, student)).status], [401, 401], 'old access is gone')
  equal((await call('POST', '/reset-password', { token: mail[0].token, password: PASSWORD })).status, 200, 'owner sets a password')

  const raced = await person('student')
  beforePatch = () => rows("update profiles set role='admin' where id=$1", [raced.id])
  equal([(await create(raced.email)).status, (await profile(raced.email)).role], [409, 'admin'], 'role changed meanwhile')
})

const status = async (id: string) => (await rows('select status from courses where id=$1', [id]))[0].status
const newCourse = async (token: string, wanted?: string) =>
  (await call('POST', '/me/courses', { title: 'T', categoryId: category.id, status: wanted }, { token })).body.course
const content = (lesson: Row = {}) => ({
  sections: [{ id: crypto.randomUUID(), title: 'S', lessons: [{ id: crypto.randomUUID(), title: 'L', type: 'video', duration: 1, content: '', ...lesson }] }],
  assessments: [], objectives: [], requirements: [], faqs: []
})

test('instructors cannot publish or unpublish through any route', async () => {
  for (const wanted of ['published', 'approved']) equal((await newCourse(teacher.token, wanted)).status, 'pending', `create ${wanted}`)
  equal((await newCourse(admin.token, 'published')).status, 'published', 'admin create')
  const { id } = await newCourse(teacher.token)
  const save = (wanted: string, who = teacher) => call('PUT', `/me/courses/${id}/content`, { ...content(), status: wanted }, who)
  equal((await save('published')).body.course.status, 'pending', 'save')
  equal((await call('PATCH', `/admin/courses/${id}`, { status: 'published' }, teacher)).status, 403, 'patch')
  equal((await call('PATCH', `/admin/courses/${id}`, { status: 'published' }, admin)).status, 200, 'admin publishes')
  for (const stale of ['draft', 'pending', 'archived', 'published']) equal((await save(stale)).body.course.status, 'published', `stale ${stale}`)
  equal([(await call('POST', '/me/teaching/status', { id, status: 'draft' }, teacher)).status, await status(id)], [409, 'published'], 'status route')
  equal((await save('draft', admin)).body.course.status, 'draft', 'admin unpublishes')
  equal([(await call('POST', '/me/teaching/status', { id, status: 'pending' }, teacher)).status, await status(id)], [200, 'pending'], 'submit')
})

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00])
const GIF_BYTES = new TextEncoder().encode('GIF89a\x01\x00')
const WEBP_BYTES = new TextEncoder().encode('RIFF\x00\x00\x00\x00WEBP')

function dataUrl(mime: string, bytes: Uint8Array): string {
  let raw = ''
  for (const byte of bytes) raw += String.fromCharCode(byte)
  return `data:${mime};base64,${btoa(raw)}`
}
async function uploadMedia(token: string, courseId: string, bytes: Uint8Array, type: string, name = 'file') {
  const form = new FormData()
  form.set('file', new File([bytes as unknown as BlobPart], name, { type }))
  return handleRequest(new Request(`${HOST}/auth/courses/media?courseId=${courseId}`, {
    method: 'POST', body: form, headers: { authorization: `Bearer ${token}` }
  }))
}

test('an uploaded file opens straight away', async () => {
  const { id } = await newCourse(teacher.token)
  const r = await uploadMedia(teacher.token, id, PNG_BYTES, 'image/png', 'a.png')
  equal([r.status, /\/object\/sign\/course-media\/.*\?token=/.test((await r.json()).url)], [200, true], 'signed')
})

test('lesson media rejects SVG, unsupported types and mismatched magic bytes', async () => {
  const { id } = await newCourse(teacher.token)
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')
  equal((await uploadMedia(teacher.token, id, svg, 'image/svg+xml', 'x.svg')).status, 415, 'svg declared')
  equal((await uploadMedia(teacher.token, id, svg, 'image/png', 'x.png')).status, 422, 'svg as png')
  equal((await uploadMedia(teacher.token, id, PNG_BYTES, 'video/mp4', 'x.mp4')).status, 422, 'png as mp4')
  equal((await uploadMedia(teacher.token, id, PNG_BYTES, 'text/html', 'x.html')).status, 415, 'html')
  equal((await uploadMedia(teacher.token, id, new Uint8Array([0, 0, 0, 24]), 'video/mp4', 'x.mp4')).status, 422, 'bad mp4')
})

test('media opens for author, admin and enrolled learner, survives a save, and outlives unpublishing', async () => {
  const { id } = await newCourse(teacher.token)
  const path = `${id}/${teacher.id}/clip.mp4`
  const stored = `${HOST}/storage/v1/object/public/course-media/${path}`
  const body = content({ videoUrl: stored, content: `<video src="${stored}">` })
  const video = (r: { body: Row }) => r.body.course.sections[0].lessons[0].videoUrl
  const signed = `${HOST}/storage/v1/object/sign/course-media/${path}?token=fresh`
  equal(video(await call('PUT', `/me/courses/${id}/content`, body, teacher)), signed, 'author save')
  const loaded = (await call('GET', `/me/courses/${id}/full`, undefined, teacher)).body.course
  equal((await call('PUT', `/me/courses/${id}/content`, loaded, teacher)).status, 200, 'round trip')
  equal((await rows('select video_url, content from lessons where id=$1', [body.sections[0].lessons[0].id]))[0],
    { video_url: stored, content: `<video src="${stored}">` }, 'stored form')

  const learner = await person('student')
  const stranger = await person('student')
  await rows('insert into enrollments(user_id,course_id) values($1,$2)', [learner.id, id])
  equal(await status(id), 'draft', 'not published')
  for (const who of [learner, teacher, admin]) equal(video(await call('GET', `/courses/${id}/full`, undefined, who)), signed, 'full')
  equal(video(await call('GET', `/admin/courses/${id}/full`, undefined, admin)), signed, 'admin studio')
  for (const who of [stranger, await person('instructor')]) equal((await call('GET', `/courses/${id}/full`, undefined, who)).status, 403, 'others')
  equal((await call('POST', '/me/enrollments', { courseId: id }, stranger)).status, 409, 'new enrolment')
})

const paidCourse = async (price = 50) => {
  const { id } = await newCourse(teacher.token)
  const exam = { id: crypto.randomUUID(), title: 'E', timeLimit: 5, passingScore: 50, retakeLimit: 3,
    questions: [{ id: crypto.randomUUID(), type: 'mc', question: 'Q', options: ['a', 'b'], answer: '0' }] }
  const body = { ...content(), assessments: [exam], hasCertificate: true, price }
  equal((await call('PUT', `/me/courses/${id}/content`, body, teacher)).status, 200, 'content')
  equal((await call('PATCH', `/admin/courses/${id}`, { status: 'published' }, admin)).status, 200, 'publish')
  return { id, lesson: body.sections[0].lessons[0].id, exam: exam.id, answers: { [exam.questions[0].id]: '0' } }
}
const buy = async (who: { token: string; ip?: string }, courseId: string) => {
  const started = await call('POST', '/checkout', { courseIds: [courseId] }, who)
  equal(started.status, 201, 'checkout')
  const paid = await call('POST', '/checkout/verify', { reference: started.body.reference }, who)
  equal([paid.status, paid.body.order.status, paid.body.enrollments.length], [200, 'completed', 1], 'paid')
  return paid.body.order.id as string
}

test('a refunded learner loses the course, its progress and its certificate, published or not', async () => {
  for (const unpublished of [false, true]) {
    const label = unpublished ? 'unpublished' : 'published'
    const { id, lesson, exam, answers } = await paidCourse()
    const [learner, kept] = [await person('student'), await person('student')]
    const order = await buy(learner, id)
    await buy(kept, id)
    if (unpublished) equal((await call('PATCH', `/admin/courses/${id}`, { status: 'draft' }, admin)).status, 200, 'unpublish')
    const use = async (who: { token: string }) => {
      const started = await call('POST', `/me/assessments/${exam}/start`, {}, who)
      const attemptId = started.body?.assessment?.attempt?.id
      return [
        (await call('GET', `/courses/${id}/full`, undefined, who)).status,
        (await call('PATCH', `/me/enrollments/${id}`, { completedLessons: [lesson] }, who)).status,
        (await call('GET', `/me/assessments/${exam}`, undefined, who)).status,
        (await call('POST', `/me/assessments/${exam}/attempt`, { answers, ...(attemptId ? { attemptId } : {}) }, who)).status
      ]
    }
    equal((await call('GET', `/courses/${id}/full`, undefined, learner)).status, 200, `${label}: before`)
    equal((await call('POST', `/admin/orders/${order}/refund`, {}, admin)).status, 200, `${label}: refund`)
    equal(await use(learner), [403, 422, 403, 403], `${label}: refunded`)
    equal(await use(kept), [200, 200, 200, 200], `${label}: another buyer`)
    equal((await rows('select user_id from certificates where course_id=$1', [id])).map(c => c.user_id), [kept.id], `${label}: certificates`)
    equal((await call('GET', '/me/enrollments', undefined, learner)).body.enrollments, [], `${label}: list`)
  }
})

/** Sends a webhook event, signed with the given key. */
async function webhook(event: string, data: Row, secret = 'test-only') {
  const body = JSON.stringify({ event, data })
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))
  const signature = [...mac].map(b => b.toString(16).padStart(2, '0')).join('')
  const lines: string[] = [], log = console.error
  console.error = (...args) => { lines.push(args.join(' ')) }
  try {
    const res = await handleRequest(new Request(`${HOST}/auth/webhook/paystack`, { method: 'POST', body, headers: { 'x-paystack-signature': signature } }))
    await res.body?.cancel()
    return { status: res.status, lines }
  } finally { console.error = log }
}
const orderRow = async (id: string) => (await rows('select * from orders where id=$1', [id]))[0]
const opens = async (who: { token: string }, course: string) => (await call('GET', `/courses/${course}/full`, undefined, who)).status
const refundData = (order: Row, extra: Row = {}) => ({
  transaction_reference: order.payment_reference, refund_reference: 'R1', amount: String(order.total * 100), currency: 'NGN', ...extra
})

test('refund webhooks settle a refund, or give access back when it fails', async () => {
  const { id, lesson } = await paidCourse()
  const learner = await person('student')
  const orderId = await buy(learner, id)
  equal((await call('PATCH', `/me/enrollments/${id}`, { completedLessons: [lesson] }, learner)).status, 200, 'progress')
  const before = await rows('select * from enrollments where user_id=$1', [learner.id])
  const refunded = await call('POST', `/admin/orders/${orderId}/refund`, {}, admin)
  equal([refunded.status, refunded.body.order.status, refunded.body.order.refundStatus], [200, 'refunded', 'pending'], 'request')
  const order = await orderRow(orderId)
  const summary = async () => { const { body } = await call('GET', '/admin/payments', undefined, admin); return [body.refundPendingCount, body.refundFailedCount, body.needsAttentionCount] }
  const listed = async () => { const o = (await call('GET', '/admin/orders', undefined, admin)).body.orders.find((o: Row) => o.id === orderId); return [o.status, o.refundStatus, o.needsAttention] }
  const [pending, failed, attention] = await summary()
  equal(await listed(), ['refunded', 'pending', false], 'listed as pending')

  for (const event of ['refund.failed', 'refund.processed', 'charge.success']) {
    equal((await webhook(event, refundData(order), 'wrong key')).status, 401, `${event}: bad signature`)
  }
  equal([await orderRow(orderId), await opens(learner, id)], [order, 403], 'nothing changed')

  brokenTable = 'apply_refund_event'
  const outage = await webhook('refund.failed', refundData(order))
  brokenTable = ''
  equal([outage.status, await opens(learner, id)], [500, 403], 'Paystack is asked to retry')

  const failure = await webhook('refund.failed', refundData(order))
  equal([failure.status, failure.lines.map(l => JSON.parse(l))], [200, [{ event: 'refund_failed', orderId, userId: learner.id,
    reference: order.payment_reference, refundReference: 'R1', accessRestored: true }]], 'failure is logged')
  equal([await opens(learner, id), await rows('select * from enrollments where user_id=$1', [learner.id])], [200, before], 'access and progress')
  equal([await listed(), await summary()], [['completed', 'failed', true], [pending - 1, failed + 1, attention + 1]], 'flagged')
  equal(await webhook('refund.failed', refundData(order)), { status: 200, lines: [] }, 'repeated')

  equal((await call('POST', `/admin/orders/${orderId}/refund`, {}, admin)).status, 200, 'second request')
  equal([(await webhook('refund.processed', refundData(order, { refund_reference: 'R2' }))).status, await opens(learner, id)], [200, 403], 'settled')
  equal([await listed(), await summary()], [['refunded', 'processed', false], [pending - 1, failed, attention]], 'finished')
  equal((await webhook('charge.success', { status: 'success', reference: order.payment_reference, amount: order.total * 100, currency: 'NGN' })).status, 200, 'late charge')
  equal(await opens(learner, id), 403, 'still refunded')
  const contradiction = await webhook('refund.failed', refundData(order, { refund_reference: 'R3' }))
  equal([JSON.parse(contradiction.lines[0]).event, await listed()], ['refund_failed_after_processed', ['refunded', 'processed', true]], 'failure after settlement')
})

test('refunds and disputes that start at Paystack reach the order', async () => {
  const { id } = await paidCourse()
  const [full, partial, disputed] = [await person('student'), await person('student'), await person('student')]
  const [a, b, c] = [await orderRow(await buy(full, id)), await orderRow(await buy(partial, id)), await orderRow(await buy(disputed, id))]
  equal([(await webhook('refund.pending', refundData(a, { refund_reference: null }))).lines, await opens(full, id)], [[], 200], 'pending')
  await webhook('refund.processed', refundData(a))
  equal([(await orderRow(a.id)).status, await opens(full, id)], ['refunded', 403], 'full')
  const part = await webhook('refund.processed', refundData(b, { amount: 100 }))
  equal([JSON.parse(part.lines[0]).event, (await orderRow(b.id)).refund_status, await opens(partial, id)], ['refund_partial', 'partial', 200], 'partial')
  const claim = { id: 9, resolution: null, transaction: { reference: c.payment_reference }, transaction_reference: null }
  equal(JSON.parse((await webhook('charge.dispute.create', claim)).lines[0]).event, 'dispute_open', 'dispute')
  const find = async (order: Row) => (await call('GET', '/admin/orders', undefined, admin)).body.orders.find((o: Row) => o.id === order.id)
  equal([(await find(c)).disputes[0].status, (await find(c)).needsAttention, (await find(b)).needsAttention], ['open', true, true], 'flagged')
  await webhook('charge.dispute.resolve', { ...claim, resolution: 'declined' })
  equal([(await find(c)).needsAttention, await opens(disputed, id)], [false, 200], 'won')
  equal(await webhook('refund.processed', refundData({ payment_reference: 'other', total: 1 })), { status: 200, lines: ['{"event":"refund_unknown_payment","reference":"other"}'] }, 'unknown payment')
  for (const [name, data, keys] of [['refund.failed', { customer: { email: 'private@x.co' } }, ['customer']], ['charge.dispute.create', { id: 1 }, ['id']], ['refund.new', refundData(b), Object.keys(refundData(b))]] as const) {
    const odd = await webhook(name, data)
    equal([odd.status, odd.lines.map(l => JSON.parse(l))], [200, [{ event: 'webhook_unreadable', name, keys }]], 'unreadable')
  }
})

test('a partial refund lowers net revenue everywhere, but not payouts', async () => {
  const { id } = await paidCourse()
  const order = await orderRow(await buy(await person('student'), id))
  const read = async () => {
    const [payments, reports, analytics] = await Promise.all(['payments', 'reports', 'analytics'].map(async p => (await call('GET', `/admin/${p}`, undefined, admin)).body))
    return [payments.netRevenue, payments.monthly.at(-1).revenue, payments.byMethod.paystack.revenue, reports.revenue.net, analytics.revenue.net, analytics.revenue.monthly.at(-1).revenue,
      -payments.refunds, -reports.revenue.refunds, -analytics.revenue.refunds,
      payments.grossRevenue, reports.revenue.gross, analytics.revenue.gross, payments.instructorPayouts, reports.revenue.payouts]
  }
  const before = await read()
  await webhook('refund.processed', refundData(order, { amount: 2000 }))
  equal((await read()).map((n, i) => Math.round((n - before[i]) * 100) / 100), [...Array(9).fill(-20), ...Array(5).fill(0)], 'change')
})

test('a failed refund from before refund records is logged and left to an admin', async () => {
  const { id } = await paidCourse(), learner = await person('student')
  const order = await orderRow(await buy(learner, id))
  await rows('delete from enrollments where order_id=$1', [order.id])
  await rows("update orders set status='refunded' where id=$1", [order.id])
  const failure = await webhook('refund.failed', refundData(order))
  equal([failure.status, failure.lines.map(l => JSON.parse(l))], [200, [{ event: 'refund_failed_needs_review', orderId: order.id, userId: learner.id,
    reference: order.payment_reference, refundReference: 'R1', accessRestored: false }]], 'logged')
  const listed = (await call('GET', '/admin/orders', undefined, admin)).body.orders.find((o: Row) => o.id === order.id)
  equal([listed.status, listed.refundStatus, listed.needsAttention, /not given back/.test(listed.refundFailedReason), await opens(learner, id)],
    ['refunded', 'needs_attention', true, true, 403], 'flagged')
  equal([(await call('POST', `/admin/orders/${order.id}/refund/resolve`, { outcome: 'failed', note: 'n', expectedStatus: 'needs_attention' }, admin)).status, await opens(learner, id)], [200, 200], 'admin restores')
})

test('the webhook completes a superseded order and flags a double payment', async () => {
  for (const twice of [false, true]) {
    const { id } = await paidCourse(), learner = await person('student')
    const reference = (await call('POST', '/checkout', { courseIds: [id] }, learner)).body.reference
    await rows("update orders set status='failed' where payment_reference=$1", [reference])
    if (twice) await buy(learner, id)
    const sent = await webhook('charge.success', charges.get(reference)!)
    const [order] = await rows('select * from orders where payment_reference=$1', [reference])
    equal([sent.status, order.status, order.duplicate_course_ids, await opens(learner, id)], [200, 'completed', twice ? [id] : [], 200], `twice: ${twice}`)
    equal(sent.lines.map(l => JSON.parse(l).event), twice ? ['duplicate_charge'] : [], 'log')
  }
})

test('admin payout totals keep the share of each sale and match the instructors', async () => {
  const { id } = await paidCourse()
  await buy(await person('student'), id)
  const [{ instructor_share: old }] = await rows('select instructor_share from platform_settings')
  const totals = async () => [(await call('GET', '/admin/payments', undefined, admin)).body.instructorPayouts, (await call('GET', '/admin/reports', undefined, admin)).body.revenue.payouts]
  const before = await totals()
  await rows('update platform_settings set instructor_share=40')
  try {
    equal([before[0] > 0, await totals()], [true, before], 'past sales keep their share')
    await buy(await person('student'), id)
    equal(await totals(), before.map(n => n + 20), 'a new sale of 50 uses the new one')
    const [{ earned }] = await rows("select sum((s->>'earnings')::numeric)::float as earned from profiles p, jsonb_array_elements(teaching_report(p.id)->'sales') s where p.role='instructor'")
    equal((await totals())[0], earned, 'same as the instructors see')
    equal((await call('GET', '/admin/payments', undefined, admin)).body.instructorShare, 40, 'current rate')
  } finally { await rows('update platform_settings set instructor_share=$1', [old]) }
})

test('a refused repeat of a refund does not settle it; a later failure still restores access', async () => {
  const { id } = await paidCourse(), learner = await person('student')
  const order = await orderRow(await buy(learner, id))
  const refund = () => call('POST', `/admin/orders/${order.id}/refund`, {}, admin)
  brokenTable = 'request_refund'
  equal((await refund()).status, 500, 'accepted at Paystack, lost here')
  brokenTable = ''
  refundReply = () => { charges.get(order.payment_reference)!.status = 'reversed'; return Response.json({ status: false, message: 'Refused' }, { status: 400 }) }
  const again = await refund()
  refundReply = undefined
  equal([again.status, again.body.order.refundStatus, await opens(learner, id)], [200, 'pending', 403], 'pending, not processed')
  await webhook('refund.failed', refundData(order))
  equal(await opens(learner, id), 200, 'restored')
})

test('admins settle a stuck refund by hand', async () => {
  const { id } = await paidCourse(), learner = await person('student')
  const order = await orderRow(await buy(learner, id))
  const resolve = (body: Row, who = admin, target = order.id) => call('POST', `/admin/orders/${target}/refund/resolve`, { expectedStatus: 'pending', ...body }, who)
  const failed = { outcome: 'failed', note: 'Seen in the dashboard' }
  equal([(await resolve({ ...failed, expectedStatus: null })).status, (await resolve(failed, admin, crypto.randomUUID())).status, (await resolve(failed, admin, 'x')).status], [409, 404, 404], 'nothing to settle')
  equal((await call('POST', `/admin/orders/${order.id}/refund`, {}, admin)).status, 200, 'refund')
  await rows("update orders set refund_status_at=now()-interval '15 days' where id=$1", [order.id])
  const listed = (await call('GET', '/admin/orders', undefined, admin)).body.orders.find((o: Row) => o.id === order.id)
  equal([listed.refundOverdue, listed.needsAttention, (await call('GET', '/admin/payments', undefined, admin)).body.refundOverdueCount], [true, true, 1], 'overdue')
  equal([(await resolve(failed, learner)).status, (await resolve(failed, teacher)).status], [403, 403], 'admins only')
  for (const body of [{ outcome: 'failed' }, { outcome: 'failed', note: ' ' }, { outcome: 'x', note: 'n' }, { outcome: 'failed', note: 'n'.repeat(1001) }]) equal((await resolve(body)).status, 422, JSON.stringify(body).slice(0, 40))
  equal([(await resolve({ ...failed, outcome: 'dismissed' })).status, await opens(learner, id)], [409, 403], 'still open')
  const done = (await resolve(failed)).body.order
  equal([done.status, done.refundStatus, done.needsAttention, done.refundNotes[0].by, done.refundNotes[0].note, await opens(learner, id)],
    ['completed', 'failed', false, admin.id, failed.note, 200], 'restored')

  const answer = async (body: Row) => { const r = await resolve(body); return [r.status, r.body.code, await opens(learner, id)] }
  const opposite = { outcome: 'processed', note: 'n' }
  equal(await answer(opposite), [409, 'REFUND_STATE_CHANGED', 200], 'second click on the old row')
  equal(await answer({ ...opposite, expectedStatus: 'failed' }), [409, 'REFUND_ALREADY_RESOLVED', 200], 'opposite')
  equal(await answer({ ...opposite, expectedStatus: 'failed', override: true }), [200, undefined, 403], 'override')
  equal((await resolve({ ...failed, expectedStatus: undefined })).status, 422, 'the status seen is required')

  const other = await person('student'), settled = await orderRow(await buy(other, id))
  await call('POST', `/admin/orders/${settled.id}/refund`, {}, admin)
  await webhook('refund.processed', refundData(settled))
  for (const [expectedStatus, code] of [['pending', 'REFUND_STATE_CHANGED'], ['processed', 'REFUND_SETTLED']]) {
    const r = await resolve({ ...failed, expectedStatus, override: true }, admin, settled.id)
    equal([r.status, r.body.code, (await orderRow(settled.id)).status, await opens(other, id)], [409, code, 'refunded', 403], code)
  }
  await webhook('refund.failed', refundData(settled, { refund_reference: 'late' }))
  const late = { ...failed, expectedStatus: 'processed' }
  equal((await resolve(late, admin, settled.id)).body.code, 'REFUND_SETTLED', 'failed later, no override')
  equal([(await resolve({ ...late, override: true }, admin, settled.id)).status, (await orderRow(settled.id)).status, await opens(other, id)], [200, 'completed', 200], 'failed later')
})

test('registration, sign-in and checkout limits are independent', async () => {
  const ip = '203.0.113.77', email = `${crypto.randomUUID()}@x.co`
  const { id } = await paidCourse()
  const counters = () => rows('select key, hits from auth_throttle order by key')
  const register = (address: string) => call('POST', '/register', { ageGroup: 'adult', name: 'N', email: address, password: PASSWORD }, { ip })
  mail.length = 0
  equal((await register(email)).status, 201, 'register')
  for (let i = 0; i < 60; i++) await register(teacher.email)
  equal((await register(`${crypto.randomUUID()}@x.co`)).status, 429, 'registration limit reached')
  equal((await call('POST', '/verify-email', { token: mail[0].token })).status, 200, 'verify')
  const signedIn = await login(email, PASSWORD, ip)
  equal(signedIn.status, 200, 'sign-in is not limited by registrations')
  for (let i = 0; i < 11; i++) await login(email, 'wrong', ip)
  equal((await login(email, PASSWORD, ip)).status, 429, 'sign-in limit reached')

  const before = await counters()
  await buy({ token: signedIn.body.token, ip }, id)
  equal(await counters(), before, 'checkout neither reads nor adds a counter')
  equal((await call('POST', '/register', { ageGroup: 'adult', name: 'N', email: `${crypto.randomUUID()}@x.co`, password: PASSWORD }, { ip: '203.0.113.78' })).status, 201, 'another address')
  equal((await login(teacher.email, PASSWORD, ip)).status, 200, 'another account')
})

test('database errors stay on the server, and a missing throttle does not stop sign-in', async () => {
  brokenTable = 'user_preferences'
  const r = await call('GET', '/me/preferences', undefined, teacher)
  equal([r.status, r.body], [500, { error: 'Failed to load preferences.', code: 'PREFERENCES_LOAD_FAILED' }], 'generic')
  brokenTable = 'throttle_hit'
  equal((await login(teacher.email, PASSWORD)).status, 200, 'fails open')
  brokenTable = ''
})

test('the instructor routes act only on instructors', async () => {
  for (const role of ['admin', 'support', 'student']) {
    const p = await person(role)
    const before = await profile(p.email)
    equal([(await call('PATCH', `/admin/instructors/${p.id}`, { isActive: false, name: 'X' }, admin)).status,
      (await call('DELETE', `/admin/instructors/${p.id}`, undefined, admin)).status, await profile(p.email)], [409, 409, before], role)
  }
  for (const id of [admin.id, admin.id.toUpperCase()]) {
    equal([(await call('PATCH', `/admin/instructors/${id}`, { is_active: false }, admin)).status,
      (await call('DELETE', `/admin/instructors/${id}`, undefined, admin)).status], [409, 409], 'self')
  }
  const nobody = `/admin/instructors/${crypto.randomUUID()}`
  equal([(await call('PATCH', nobody, { name: 'X' }, admin)).status, (await call('DELETE', nobody, undefined, admin)).status], [404, 404], 'unknown')

  for (const [method, body] of [['PATCH', { isActive: false }], ['DELETE', undefined]] as const) {
    const raced = await person('instructor')
    beforePatch = () => rows("update profiles set role='admin' where id=$1", [raced.id])
    const r = await call(method, `/admin/instructors/${raced.id}`, body, admin)
    const now = await profile(raced.email)
    equal([r.status, now.role, now.is_active], [409, 'admin', true], `${method}: promoted meanwhile`)
  }

  const leaving = await person('instructor')
  const path = `/admin/instructors/${leaving.id}`
  const { id: course } = await newCourse(leaving.token)
  await call('PATCH', `/admin/courses/${course}`, { status: 'published' }, admin)
  equal((await call('PATCH', path, {}, admin)).status, 422, 'nothing to update')
  equal((await call('PATCH', path, { title: 'Dr' }, admin)).body.instructor.title, 'Dr', 'edit')
  const kept = await call('DELETE', path, undefined, admin)
  equal([kept.status, kept.body.code, (await profile(leaving.email)).role, (await call('GET', '/me', undefined, leaving)).status],
    [409, 'USER_OWNS_COURSES', 'instructor', 200], 'still owns a course')
  equal((await call('PATCH', `/admin/courses/${course}`, { instructorId: teacher.id }, admin)).status, 200, 'reassign')
  const removed = await call('DELETE', path, undefined, admin)
  equal([removed.status, removed.body.profile.role, removed.body.profile.isActive], [200, 'student', false], 'removed')
  equal((await call('GET', '/me', undefined, leaving)).status, 401, 'signed out')
  equal((await rows('select is_revoked from user_sessions where user_id=$1', [leaving.id]))[0].is_revoked, true, 'session revoked')
  equal((await call('DELETE', path, undefined, admin)).status, 409, 'twice')
})

test('admins cannot lock themselves out, whatever the case of the id', async () => {
  const boss = await person('admin')
  for (const id of [boss.id, boss.id.toUpperCase()]) {
    const path = `/admin/users/${id}`
    equal([(await call('PATCH', path, { is_active: false }, boss)).status, (await call('PATCH', path, { role: 'student' }, boss)).status,
      (await call('DELETE', path, undefined, boss)).status], [400, 400, 400], id)
  }
  // Leave two admins, then let each act on the other at the same moment.
  await rows("update profiles set role='support' where role='admin' and id<>all($1)", [[admin.id, boss.id]])
  try {
    for (const patch of [{ role: 'student' }, { is_active: false }]) {
      beforePatch = () => rows('update profiles set is_active=false where id=$1', [admin.id])
      const r = await call('PATCH', `/admin/users/${boss.id}`, patch, admin)
      const left = await profile(boss.email)
      equal([r.status, left.role, left.is_active], [409, 'admin', true], JSON.stringify(patch))
      await rows('update profiles set is_active=true where id=$1', [admin.id])
      await rows('update user_sessions set is_revoked=false where user_id=$1', [admin.id])
    }
    await rows('update courses set instructor_id=$1 where instructor_id=$2', [teacher.id, admin.id]) // course owners cannot be demoted
    equal((await call('PATCH', `/admin/users/${admin.id}`, { role: 'support' }, boss)).status, 200, 'one of two')
    equal((await call('DELETE', '/account', { password: PASSWORD }, boss)).status, 409, 'last admin deletes own account')
  } finally {
    await rows("update profiles set role='admin' where id=$1", [admin.id])
  }
  equal((await call('DELETE', `/admin/users/${boss.id}`, undefined, admin)).status, 204, 'another admin can be deleted')
})

test('course owners offered are those who can edit courses', async () => {
  const people = [await person('instructor'), await person('admin'), await person('support'), await person('student')]
  const offered = (await call('GET', '/admin/instructors', undefined, admin)).body.instructors.map((p: Row) => p.id)
  equal(people.map(p => offered.includes(p.id)), [true, true, false, false], 'roles')
})

test('a refused email change says how long to wait', async () => {
  const target = `${crypto.randomUUID()}@x.co`
  const recent = await sha256Hex(`mail-recent:change\n${target}`)
  const change = async () => call('POST', '/me/email', { newEmail: target, password: PASSWORD }, await person('student'))
  equal((await change()).status, 200, 'first')
  await rows("update auth_throttle set expires_at=now()+interval '30 seconds' where key=$1", [recent])
  const soon = await change()
  equal([soon.status, soon.retry > 0 && soon.retry <= 30, soon.body.retryAfter === soon.retry], [429, true, true], 'cooldown')
  for (let i = 0; i < 4; i++) {
    await rows("update auth_throttle set expires_at=now()-interval '1 second' where key=$1", [recent])
    equal((await change()).status, 200, `sent ${i + 2}`)
  }
  const both = await change()
  equal([both.status, both.retry > 3500 && both.retry <= 3600], [429, true], 'the cooldown would end first, the hourly limit would not')
  await rows("update auth_throttle set expires_at=now()-interval '1 second' where key=$1", [recent])
  const hourly = await change()
  equal([hourly.status, hourly.retry > 3500 && hourly.retry <= 3600], [429, true], 'hourly limit')
})

test('deleting a course owner is refused with a reason, and nothing is deleted', async () => {
  const owner = await person('instructor')
  const { id } = await newCourse(owner.token)
  const path = `/admin/users/${owner.id}`
  const r = await call('DELETE', path, undefined, admin)
  equal([r.status, r.body.code, !!await profile(owner.email), await status(id)], [409, 'USER_OWNS_COURSES', true, 'draft'], 'refused')
  equal((await call('PATCH', `/admin/courses/${id}`, { instructorId: teacher.id }, admin)).status, 200, 'reassign')
  equal((await call('DELETE', path, undefined, admin)).status, 204, 'then deleted')
})

test('account searches take the text literally', async () => {
  const mark = crypto.randomUUID().slice(0, 8)
  const names = ['a,role.eq.admin', '50%', 'x)y', 'say "hi"', 'back\\slash', 'under_score', 'st*r', 'plain'].map(n => `${mark} ${n}`)
  for (const name of names) await person('instructor', { name })
  for (const [route, list] of [['/admin/users', 'users'], ['/admin/instructors/detailed', 'instructors']]) {
    const find = async (search: string) => {
      const r = await call('GET', `${route}?search=${encodeURIComponent(search)}`, undefined, admin)
      equal(r.status, 200, `${route} ${search}`)
      return r.body[list].map((u: Row) => u.name).sort()
    }
    for (const name of names) equal(await find(name.toUpperCase()), [name], `${route} ${name}`)
    equal(await find(mark), [...names].sort(), 'substring')
    for (const hostile of ['a,role.eq.admin', '%', ')', '"', '\\', '_']) {
      equal((await find(hostile)).filter((n: string) => !n.toLowerCase().includes(hostile)), [], `${route} ${hostile}`)
    }
    for (const hostile of ['nobody,role.eq.admin', 'nobody"),role.eq.admin', 'nobody%",role.eq.admin,name.ilike."', 'no\0body']) {
      equal(await find(hostile), [], `${route} ${hostile}`)
    }
    equal(await find(`${mark} plain`.padEnd(5000, '*')), [], 'overlong')
  }
})

test('an instructor cannot be given a blank name', async () => {
  const p = await person('instructor')
  for (const name of ['', '  \t', null, 5]) {
    equal([(await call('PATCH', `/admin/instructors/${p.id}`, { name }, admin)).status, (await profile(p.email)).name], [422, 'instructor'], JSON.stringify(name))
  }
  equal((await call('PATCH', `/admin/instructors/${p.id}`, { name: ' New ' }, admin)).body.instructor.name, 'New', 'trimmed')
})

test('only accounts that can edit courses are offered or accepted as owners', async () => {
  const good = [await person('instructor'), await person('admin')]
  const bad = [await person('support'), await person('student'), await person('instructor', { is_active: false }),
    await person('admin', { is_active: false }), await person('instructor', { email_confirmed: false })]
  const offered = (await call('GET', '/admin/instructors', undefined, admin)).body.instructors.map((p: Row) => p.id)
  const { id } = await newCourse(teacher.token)
  const owner = async () => (await rows('select instructor_id from courses where id=$1', [id]))[0].instructor_id
  const create = async (instructorId: string) => (await call('POST', '/admin/courses', { title: 'T', categoryId: category.id, instructorId }, admin)).status
  const assign = async (instructorId: string, who = admin) => (await call('PATCH', `/admin/courses/${id}`, { instructorId }, who)).status
  for (const p of bad) equal([offered.includes(p.id), await create(p.id), await assign(p.id), await owner()], [false, 422, 422, teacher.id], p.email)
  for (const other of [crypto.randomUUID(), 'junk']) equal([await create(other), await assign(other)], [422, 422], other)
  for (const p of good) equal([offered.includes(p.id), await create(p.id), await assign(p.id), await owner()], [true, 201, 200, p.id], p.email)

  await rows('update profiles set is_active=false where id=$1', [good[1].id])
  equal((await call('PATCH', `/admin/courses/${id}`, { instructorId: good[1].id, title: 'Kept' }, admin)).status, 200, 'unchanged owner')
  equal(await assign(teacher.id), 200, 'back')

  // Instructors cannot choose an owner: not by the admin route, on create, or on save.
  equal([await assign(good[0].id, teacher), await owner()], [403, teacher.id], 'admin route')
  const made = await call('POST', '/me/courses', { title: 'T', categoryId: category.id, instructorId: good[0].id }, teacher)
  equal(made.body.course.instructorId, teacher.id, 'create')
  equal([(await call('PUT', `/me/courses/${id}/content`, { ...content(), instructorId: good[0].id }, teacher)).status, await owner()], [200, teacher.id], 'save')
})

test('the instructors list holds only instructors', async () => {
  const listed = (await call('GET', '/admin/instructors/detailed', undefined, admin)).body.instructors
  equal([listed.some((p: Row) => p.id === teacher.id), listed.every((p: Row) => p.role === 'instructor')], [true, true], 'roles')
})

test('an email change refused by the cooldown does not use the hourly allowance', async () => {
  const user = await person('student')
  const change = (newEmail: string) => call('POST', '/me/email', { newEmail, password: PASSWORD }, user)
  equal((await change('first@allow.co')).status, 200, 'first')
  for (let i = 0; i < 8; i++) {
    const r = await change('first@allow.co')
    equal([r.status, r.retry > 0 && r.retry <= 120], [429, true], 'cooldown')
  }
  for (let i = 0; i < 4; i++) equal((await change(`other${i}@allow.co`)).status, 200, `allowed ${i + 2}`)
  const over = await change('sixth@allow.co')
  equal([over.status, over.retry > 3500], [429, true], 'five sent, sixth refused')
})

test('a course owner cannot lose the author role, but can be suspended', async () => {
  for (const from of ['instructor', 'admin']) {
    const owner = await person(from), path = `/admin/users/${owner.id}`
    const { id } = await newCourse(owner.token)
    const before = await profile(owner.email)
    for (const role of ['student', 'support']) {
      const r = await call('PATCH', path, { role, name: 'X', is_active: false }, admin)
      equal([r.status, r.body.code, await profile(owner.email)], [409, 'USER_OWNS_COURSES', before], `${from} to ${role}`)
    }
    equal((await call('PATCH', path, { role: from === 'admin' ? 'instructor' : 'admin' }, admin)).status, 200, 'still an author')
    equal((await call('PATCH', path, { is_active: false }, admin)).body.user.isActive, false, 'suspended')
    await call('PATCH', `/admin/courses/${id}`, { instructorId: teacher.id }, admin)
    equal((await call('PATCH', path, { role: 'student' }, admin)).body.user.role, 'student', 'after reassignment')
  }
})

test('a course assigned during a demotion keeps its author', async () => {
  for (const [method, route, body] of [['PATCH', '/admin/users', { role: 'student' }], ['DELETE', '/admin/instructors', undefined]] as const) {
    const owner = await person('instructor')
    beforePatch = () => rows("insert into courses(title,slug,instructor_id,category_id) values('T',gen_random_uuid(),$1,$2)", [owner.id, category.id])
    const r = await call(method, `${route}/${owner.id}`, body, admin)
    equal([r.status, r.body.code, (await profile(owner.email)).role], [409, 'USER_OWNS_COURSES', 'instructor'], route)
  }
})

test('a course cannot be given to someone demoted meanwhile', async () => {
  const { id } = await newCourse(teacher.token)
  const course = { title: 'T', categoryId: category.id }
  for (const [method, path, asSelf] of [['POST', '/admin/courses', false], ['PATCH', `/admin/courses/${id}`, false], ['POST', '/me/courses', true]] as const) {
    const owner = await person('instructor')
    beforeCourseWrite = () => rows("update profiles set role='student' where id=$1", [owner.id])
    const r = await call(method, path, { ...course, instructorId: owner.id }, asSelf ? owner : admin)
    equal([r.status, (await rows('select id from courses where instructor_id=$1', [owner.id])).length], [422, 0], `${method} ${path}`)
  }
  // Sending back a suspended owner is still accepted.
  const owner = await person('instructor')
  const { id: own } = await newCourse(owner.token)
  await call('PATCH', `/admin/users/${owner.id}`, { is_active: false }, admin)
  equal((await call('PATCH', `/admin/courses/${own}`, { title: 'New', instructorId: owner.id }, admin)).status, 200, 'suspended owner')
})

test('a category named in another script gets a slug', async () => {
  const create = async (name: string) => (await call('POST', '/admin/categories', { name }, admin)).body.category.slug
  equal([/^category-[0-9a-f]{8}$/.test(await create('لغة')), await create('Ìmọ̀ Ẹ̀rọ')], [true, 'imo-ero'], 'slugs')
})

test('course slugs keep the letters of a title in any script', async () => {
  const mark = crypto.randomUUID().slice(0, 8)
  const create = async (title: string, slug?: string) => (await call('POST', '/admin/courses', { title, slug, categoryId: category.id, instructorId: teacher.id }, admin)).body.course.slug
  equal(await create(`Ẹ̀kọ́ Ìṣirò ${mark}`), `eko-isiro-${mark}`, 'Yoruba')
  equal(await create(`Ɓera Ɗalibi ƙwarai ƴanci ${mark}`), `bera-dalibi-kwarai-yanci-${mark}`, 'Hausa')
  equal(await create(`Plain Title: ${mark}!`), `plain-title-${mark}`, 'English, as before')
  equal(await create('درس', `Own ${mark}`), `own-${mark}`, 'slug asked for')
  for (const title of ['كوئس دا هوسا', 'درس 12', 'C++']) {
    const slugs = [await create(title), await create(title)]
    equal([slugs.every(s => /^course-[0-9a-f]{8}$/.test(s)), slugs[0] !== slugs[1]], [true, true], title)
  }
  const again = await create(`Plain Title: ${mark}!`)
  equal([again.startsWith(`plain-title-${mark}-`)], [true], 'taken')
  const { status: made, body } = await call('POST', '/me/courses', { title: 'درس', categoryId: category.id }, teacher)
  equal([made, /^course-[0-9a-f]{8}$/.test(body.course.slug)], [201, true], 'instructor route')
})

test('course searches and slugs are taken literally', async () => {
  const mark = crypto.randomUUID().slice(0, 8)
  const titles = [`${mark} a,status.eq.draft`, `${mark} 50%`, `${mark} x)y "q"`, `${mark} plain`]
  const slug = `${mark}-Open`
  for (const [i, title] of titles.entries()) {
    await rows("insert into courses(title,slug,instructor_id,category_id,status) values($1,$2,$3,$4,'published')",
      [title, i === 3 ? slug : crypto.randomUUID(), teacher.id, category.id])
  }
  const find = async (search: string) => {
    const r = await call('GET', `/admin/courses?perPage=100&search=${encodeURIComponent(search)}`, undefined, admin)
    equal(r.status, 200, search)
    return r.body.courses.map((c: Row) => c.title).sort()
  }
  for (const title of titles) equal(await find(title), [title], title)
  equal(await find(mark), [...titles].sort(), 'substring')
  equal(await find(slug), [titles[3]], 'by slug')
  const { counts } = (await call('GET', '/admin/courses?status=draft&search=nobody', undefined, admin)).body
  const [real] = await rows("select count(*)::int as all, count(*) filter (where status='published')::int as published, count(*) filter (where status='pending')::int as pending, count(*) filter (where status='draft')::int as draft from courses")
  equal(counts, real, 'counts ignore the filters')
  equal((await find('%')).filter((t: string) => !t.includes('%')), [], 'percent')
  for (const hostile of ['nobody,status.eq.published', 'nobody%",status.eq.published,title.ilike."', 'nobody)']) equal(await find(hostile), [], hostile)

  const open = async (value: string) => (await call('GET', `/courses?slug=${encodeURIComponent(value)}`)).status
  equal([await open(slug), await open(slug.toLowerCase())], [200, 200], 'any case')
  equal([await open(`${mark}%`), await open(`${mark}*`), await open(`${mark}_Open`)], [404, 404, 404], 'no wildcards')
  const listed = async (search: string) => (await call('GET', `/courses?search=${encodeURIComponent(search)}`)).body.courses.map((c: Row) => c.title)
  for (const title of titles) equal(await listed(title), [title], `public: ${title}`)
  equal([await listed('nobody,status.eq.published'), await listed(`${mark}%`)], [[], []], 'public search')
})

test('an instructor who owns courses is told how to delete the account', async () => {
  const owner = await person('instructor')
  const { id } = await newCourse(owner.token)
  const r = await call('DELETE', '/account', { password: PASSWORD }, owner)
  equal([r.status, r.body.code, /admin/.test(r.body.error), !!await profile(owner.email)], [409, 'USER_OWNS_COURSES', true, true], 'refused')
  await call('PATCH', `/admin/courses/${id}`, { instructorId: teacher.id }, admin)
  equal((await call('DELETE', '/account', { password: PASSWORD }, owner)).status, 204, 'after reassignment')
})

test('malformed ids are not found, and ids work in any case', async () => {
  const p = await person('instructor')
  const { id } = await newCourse(teacher.token)
  for (const bad of ['junk', `%20${p.id}`, '%00', `{${p.id}}`, `%7B${p.id}%7D`, p.id.replaceAll('-', ''), `${p.id}x`]) {
    const statuses = []
    for (const route of ['/admin/users', '/admin/instructors', '/admin/courses']) {
      statuses.push((await call('PATCH', `${route}/${bad}`, { name: 'X', title: 'X' }, admin)).status, (await call('DELETE', `${route}/${bad}`, undefined, admin)).status)
    }
    for (const route of ['/admin/courses', '/me/courses', '/courses']) statuses.push((await call('GET', `${route}/${bad}/full`, undefined, admin)).status)
    for (const route of ['/admin/courses', '/me/courses']) statuses.push((await call('PUT', `${route}/${bad}/content`, content(), admin)).status)
    statuses.push((await call('POST', '/me/teaching/status', { id: decodeURIComponent(bad), status: 'draft' }, teacher)).status)
    statuses.push((await call('POST', `/courses/media?courseId=${bad}`, undefined, teacher)).status)
    equal(statuses, Array(13).fill(404), bad)
  }
  equal((await profile(p.email)).name, 'instructor', 'untouched')
  for (const query of ['instructor=junk', 'path=junk']) equal(await call('GET', `/courses?${query}`), { status: 200, body: { courses: [], total: 0, hasMore: false }, retry: 0 }, query)
  const list = await call('GET', '/admin/courses?category=junk', undefined, admin)
  equal([list.status, list.body.courses, list.body.total], [200, [], 0], 'category filter')
  const course = { title: 'T', categoryId: 'junk', instructorId: teacher.id }
  equal([(await call('POST', '/admin/courses', course, admin)).status, (await call('POST', '/me/courses', course, teacher)).status,
    (await call('PATCH', `/admin/courses/${id}`, course, admin)).status], [422, 422, 422], 'category in a body')

  equal((await call('PATCH', `/admin/users/${p.id.toUpperCase()}`, { name: 'A' }, admin)).body.user.name, 'A', 'user')
  equal((await call('PATCH', `/admin/instructors/${p.id.toUpperCase()}`, { name: 'B' }, admin)).body.instructor.name, 'B', 'instructor')
  equal((await call('GET', `/me/courses/${id.toUpperCase()}/full`, undefined, teacher)).body.course.id, id, 'course')
})

test('malformed ids never reach the database', async () => {
  const learner = await person('student'), unknown = crypto.randomUUID()
  const [note] = await rows("insert into announcements(author_id,title,body) values($1,'N','') returning id", [admin.id])
  const statuses = async (id: string) => {
    const routes: [string, string, unknown, { token: string }][] = [
      ['PATCH', `/admin/categories/${id}`, { name: 'X' }, admin], ['DELETE', `/admin/categories/${id}`, undefined, admin],
      ['GET', `/me/assessments/${id}`, undefined, learner], ['POST', `/me/assessments/${id}/attempt`, { answers: {} }, learner],
      ['POST', `/admin/orders/${id}/refund`, {}, admin], ['POST', `/admin/orders/${id}/refund/resolve`, { outcome: 'failed', note: 'n', expectedStatus: null }, admin],
      ['PATCH', `/me/enrollments/${id}`, {}, learner], ['POST', '/me/enrollments', { courseId: id }, learner], ['POST', '/checkout', { courseIds: [id] }, learner],
      ['POST', '/admin/announcements', { title: 'A', courseId: id }, admin], ['GET', `/courses?slug=${id}`, undefined, learner], ['GET', `/verify-certificate/${id}`, undefined, learner]
    ]
    const found = []
    for (const [method, path, body, who] of routes) found.push((await call(method, path, body, who)).status)
    return found
  }
  const expected = [404, 404, 404, 404, 404, 404, 422, 409, 409, 422, 404, 404]
  equal(await statuses(unknown), expected, 'unknown')
  databaseErrors.length = 0
  for (const bad of ['junk', `${unknown}x`]) {
    equal(await statuses(bad), expected, bad)
    equal((await call('DELETE', `/admin/announcements/${bad}`, undefined, admin)).status, 404, 'announcement')
  }
  equal((await call('PATCH', `/me/enrollments/${unknown}`, { currentLessonId: 'junk' }, learner)).status, 422, 'lesson')
  equal(databaseErrors, [], 'nothing was sent')
  for (const path of ['/me/lists', '/me/forum']) equal((await call('POST', path, { list: 'cart', add: true, action: 'discussion', courseId: 'junk', title: 'T', text: 'T' }, learner)).status, 422, path)
  equal((await call('GET', '/me/messages?peer=junk', undefined, learner)).status, 422, 'peer')
  equal((await call('DELETE', `/admin/announcements/${note.id}`, undefined, admin)).status, 200, 'deleted')
  equal((await rows('select id from announcements where id=$1', [note.id])).length, 0, 'gone')
  equal((await call('DELETE', `/admin/announcements/${note.id}`, undefined, admin)).status, 404, 'already deleted')
})

test('control characters are dropped from a search', async () => {
  const name = `Nul ${crypto.randomUUID()}`
  await person('instructor', { name })
  for (const [route, list] of [['/admin/users?perPage=100', 'users'], ['/admin/instructors/detailed?', 'instructors'], ['/admin/courses?perPage=100', 'courses'], ['/courses?', 'courses']]) {
    const find = async (search: string) => (await call('GET', `${route}&search=${encodeURIComponent(search)}`, undefined, admin)).body[list].map((r: Row) => r.id)
    for (const blank of ['\0', '\x01\x02', ' \x7f ']) equal(await find(blank), await find(''), `${route} ${JSON.stringify(blank)}: no search`)
    if (list !== 'courses') equal((await find(name.replace('Nul', 'N\0u\x01l'))).length, 1, `${route} inside`)
  }
})

/** A published course with one assessment, and a learner enrolled in it. */
async function examCourse(questions: Row[], exam: Row = {}) {
  const { id } = await newCourse(teacher.token)
  const assessment = { id: crypto.randomUUID(), title: 'E', timeLimit: 10, passingScore: 50, retakeLimit: 2, ...exam,
    questions: questions.map(q => ({ id: crypto.randomUUID(), question: 'Q', options: ['a', 'b'], answer: '0', ...q })) }
  const body = { ...content(), assessments: [assessment], hasCertificate: true }
  equal((await call('PUT', `/me/courses/${id}/content`, body, teacher)).status, 200, 'content')
  const learner = await person('student')
  await rows('insert into enrollments(user_id,course_id) values($1,$2)', [learner.id, id])
  const path = `/me/assessments/${assessment.id}`
  return {
    id, learner, questions: assessment.questions.map(q => q.id), lesson: body.sections[0].lessons[0].id,
    open: async () => (await call('GET', path, undefined, learner)).body.assessment,
    listed: async () => (await call('GET', '/me/assessments', undefined, learner)).body.assessments[0],
    start: (attemptId?: string) => call('POST', `${path}/start`, { attemptId }, learner),
    draft: (answers: unknown, attemptId: string, who = learner) => call('PUT', `${path}/attempt/draft`, { answers, attemptId }, who),
    finish: (attemptId: string) => call('POST', `${path}/attempt`, { attemptId, fromDraft: true }, learner),
    submit: (answers: Row, attemptId?: string) => call('POST', `${path}/attempt`, { answers, attemptId }, learner),
    /** Moves the running attempt back in time. */
    wait: (seconds: number) => rows(`update assessment_attempts set started_at=started_at-$2*interval '1 second',
      deadline=deadline-$2*interval '1 second' where status='open' and assessment_id=$1`, [assessment.id, seconds])
  }
}
const mc = { type: 'mc' }, essay = { type: 'essay', answer: '', options: [] }

test('an assessment is timed by the server, and leaving it does not restart the clock', async () => {
  const exam = await examCourse([mc])
  equal([(await exam.open()).attempt, (await exam.open()).questionCount], [null, 1], 'looking does not start it')
  const [one, two] = await Promise.all([exam.start(), exam.start()])
  const { attempt, attemptCount, questions } = one.body.assessment
  equal([one.status, two.body.assessment.attempt.id, attempt.remainingSeconds, attemptCount, questions.length], [200, attempt.id, 600, 0, 1], 'two devices, one attempt')
  await exam.wait(300)
  const again = (await exam.start()).body.assessment.attempt
  equal([again.id, again.remainingSeconds > 290 && again.remainingSeconds <= 300], [attempt.id, true], 'the clock kept running')
  equal([(await exam.open()).attempt.id, (await exam.listed()).attempt.id, (await exam.listed()).attemptCount], [attempt.id, attempt.id, 0], 'shown as running')
  await exam.wait(310) // 10 seconds late: within the allowance
  equal((await exam.start()).body.assessment.attempt.remainingSeconds, 0, 'never negative')
  const sent = await exam.submit({ [exam.questions[0]]: '0' }, attempt.id)
  equal([sent.status, sent.body.result.score, sent.body.result.passed], [200, 100, true], 'slow network')
  equal((await exam.submit({}, attempt.id)).body, sent.body, 'sent twice, stored once')
  equal([(await exam.listed()).attemptCount, (await exam.listed()).attempt], [1, null], 'one attempt used')
  equal((await exam.listed()).timedOut, null, 'handed in')
})

test('an attempt that runs out is not scored and is used up', async () => {
  const exam = await examCourse([mc])
  const right = { [exam.questions[0]]: '0' }
  const first = (await exam.start()).body.assessment.attempt.id
  await exam.wait(640)
  const { attemptCount, attempt, bestScore, passed } = await exam.listed()
  equal([attemptCount, attempt, bestScore, passed], [1, null, 0, false], 'expired before anything says so')
  equal((await exam.listed()).timedOut, { score: null, scored: false }, 'the learner is told')
  const attempts = async () => (await call('GET', '/admin/assessment-attempts', undefined, admin)).body.attempts.filter((a: Row) => a.courseId === exam.id || a.id === first)
  equal((await attempts()).map((a: Row) => a.status), ['expired'], 'admin list')
  const late = await exam.submit(right, first)
  equal([late.status, late.body.code], [409, 'attempt_expired'], 'too late')
  equal((await rows('select status,score,passed,answers from assessment_attempts where id=$1', [first]))[0],
    { status: 'expired', score: 0, passed: false, answers: right }, 'late answers are kept, unscored')
  const second = (await exam.start()).body.assessment.attempt.id
  equal(second !== first, true, 'a new attempt')
  equal((await call('GET', '/admin/assessment-attempts', undefined, admin)).body.attempts.some((a: Row) => a.id === second), false, 'not in the admin list while open')
  // The last attempt is running, so the first one must not give the answers away.
  const wrong = await exam.submit({ [exam.questions[0]]: '1' }, second)
  equal([wrong.body.result.passed, wrong.body.result.gradedAnswers[exam.questions[0]].correct], [false, '0'], 'answers after the last attempt')
  const over = await exam.start()
  equal([over.status, over.body.code], [409, 'attempts_used'], 'no attempts left')
  equal((await exam.submit(right)).body.code, 'attempt_not_started', 'must start before submitting')
  equal([(await exam.submit(right, crypto.randomUUID())).body.code, (await exam.submit(right, 'junk')).body.code],
    ['attempt_not_started', 'attempt_not_started'], 'an attempt of nobody')
})

test('starting an attempt is required by default, and can be relaxed for older clients', async () => {
  const exam = await examCourse([mc], { retakeLimit: 3 })
  const wrong = { [exam.questions[0]]: '1' }
  const alone = await exam.submit(wrong)
  equal([alone.status, alone.body.code], [409, 'attempt_not_started'], 'refused by default')
  const hidden = await exam.open()
  equal([hidden.questions, hidden.questionCount], [[], 1], 'questions hidden until start')
  const started = (await exam.start()).body.assessment
  equal([started.questions.length, (await exam.open()).questions.length, (await exam.submit(wrong, started.attempt.id)).status], [1, 1, 200], 'started')

  Deno.env.set('ASSESSMENT_START_REQUIRED', 'false')
  try {
    const legacy = await examCourse([mc], { retakeLimit: 3 })
    const wrongLegacy = { [legacy.questions[0]]: '1' }
    const stored = await legacy.submit(wrongLegacy)
    equal([stored.status, stored.body.result.gradedAnswers[legacy.questions[0]].correct], [200, null], 'legacy stored as before')
    const { id } = (await legacy.start()).body.assessment.attempt
    equal((await legacy.submit(wrongLegacy)).body.result.attemptId, id, 'ends the running attempt')
  } finally { Deno.env.delete('ASSESSMENT_START_REQUIRED') }
})

test('essays are handed in, never scored, and do not hold back the certificate', async () => {
  const only = await examCourse([essay], { timeLimit: 0 })
  equal((await call('PATCH', `/me/enrollments/${only.id}`, { completedLessons: [only.lesson] }, only.learner)).body.enrollment.certificateIssued, false, 'not handed in')
  const blank = (await only.submit({ [only.questions[0]]: '  ' }, (await only.start()).body.assessment.attempt.id)).body.result
  equal([blank.passed, blank.awaitingReview, blank.certificateIssued], [false, false, false], 'nothing written')
  const { attempt } = (await only.start()).body.assessment
  equal([attempt.deadline, attempt.remainingSeconds], [null, null], 'untimed')
  const sent = (await only.submit({ [only.questions[0]]: 'My essay' }, attempt.id)).body.result
  equal([sent.awaitingReview, sent.passed, sent.total, sent.certificateIssued], [true, false, 0, true], 'handed in')
  const { awaitingReview, passed } = await only.listed()
  equal([awaitingReview, passed], [true, false], 'list')

  const mixed = await examCourse([mc, essay])
  const halfAttempt = (await mixed.start()).body.assessment.attempt.id
  const half = (await mixed.submit({ [mixed.questions[1]]: 'My essay' }, halfAttempt)).body.result
  equal([half.score, half.total, half.passed, half.awaitingReview], [0, 1, false, false], 'an essay cannot pass it')
  const fullAttempt = (await mixed.start()).body.assessment.attempt.id
  const full = (await mixed.submit({ [mixed.questions[0]]: '0' }, fullAttempt)).body.result
  equal([full.score, full.total, full.passed], [100, 1, true], 'nor fail it')
  equal((await (await examCourse([])).start()).status, 422, 'no questions')
})

test('attempts in progress and essays are left out of the pass rate', async () => {
  const report = async () => (await call('GET', '/admin/reports', undefined, admin)).body.assessments
  const before = await report()
  await (await examCourse([mc])).start()
  equal(await report(), { ...before, totalAssessments: before.totalAssessments + 1 }, 'in progress')
  const only = await examCourse([essay])
  const attemptId = (await only.start()).body.assessment.attempt.id
  await only.submit({ [only.questions[0]]: 'My essay' }, attemptId)
  equal(await report(), { ...before, totalAssessments: before.totalAssessments + 2, attempts: before.attempts + 1 }, 'essay')
})

test('the catalogue loads page by page, with search, filters and order', async () => {
  const mark = crypto.randomUUID().slice(0, 8)
  for (let i = 0; i < 7; i++) {
    await rows(`insert into courses(title,slug,instructor_id,category_id,status,price,discount_price,level,has_certificate,student_count,created_at)
      values($1,gen_random_uuid(),$2,$3,'published',$4,$5,$6,$7,$8,'2026-01-01')`,
      [`${mark} ${i}`, teacher.id, category.id, i * 10, i === 3 ? 0 : i === 4 ? 5 : null, i % 2 ? 'Beginner' : 'Advanced', i < 2, i])
  }
  const list = async (query: string) => (await call('GET', `/courses?search=${mark}&${query}`)).body
  const titles = (r: Row) => r.courses.map((c: Row) => c.title.split(' ')[1]).join('')
  const pages = [await list('limit=3'), await list('limit=3&offset=3'), await list('limit=3&offset=6')]
  equal(pages.map(p => [p.courses.length, p.total, p.hasMore]), [[3, 7, true], [3, 7, true], [1, 7, false]], 'pages')
  equal(new Set(pages.flatMap(p => p.courses.map((c: Row) => c.id))).size, 7, 'nothing twice, although all are equally new')
  equal(await list('offset=7'), { courses: [], total: 7, hasMore: false }, 'at the end')
  equal(await list('offset=50'), { courses: [], hasMore: false }, 'past the end')
  equal([(await list('')).courses.length, (await list('offset=-2&limit=x')).courses.length], [7, 7], 'older clients')
  equal([titles(await list('sort=popular&limit=2')), titles(await list('sort=price-desc&limit=2')), titles(await list('sort=price-asc&limit=3&price=paid'))], ['65', '65', '412'], 'order')
  equal((await Promise.all(['price=free&sort=popular', 'price=discount', 'certificate=true&sort=popular', 'level=Beginner&sort=popular', 'level=junk'].map(list))).map(titles), ['30', '4', '10', '531', ''], 'filters')
  equal([(await list('sort=constructor')).total, (await list('category=none')).total], [7, 0], 'unknown values')
})

test('going on with an attempt that has ended never starts another', async () => {
  const exam = await examCourse([mc])
  const { id } = (await exam.start()).body.assessment.attempt
  equal((await exam.start(id)).body.assessment.attempt.id, id, 'still running')
  await exam.wait(640)
  const late = await exam.start(id)
  equal([late.status, late.body.code, late.body.result], [409, 'attempt_expired', undefined], 'over')
  equal([(await exam.listed()).attemptCount, (await exam.listed()).attempt], [1, null], 'one attempt used')
  const next = (await exam.start()).body.assessment.attempt.id
  equal(next !== id, true, 'an explicit start')
  await exam.draft({ [exam.questions[0]]: '0' }, next)
  await exam.wait(640)
  const scored = await exam.start(next)
  equal([scored.body.code, scored.body.result.score, scored.body.result.passed, scored.body.result.fromDraft], ['attempt_expired', 100, true, true], 'with its result')
  equal((await exam.listed()).timedOut, { score: 100, scored: true }, 'the learner is told')
  const other = await examCourse([mc])
  const sent = (await other.start()).body.assessment.attempt.id
  await other.submit({}, sent)
  const again = await other.start(sent)
  equal([again.body.code, again.body.result.score], ['attempt_submitted', 0], 'submitted elsewhere')
  equal([(await other.start(id)).body.code, (await other.start('junk')).body.code], ['attempt_not_started', 'attempt_not_started'], 'unknown')
})

test('a draft comes back on another device and is scored when nobody submits', async () => {
  const exam = await examCourse([mc, essay])
  const { id } = (await exam.start()).body.assessment.attempt
  const right = { [exam.questions[0]]: '0', [exam.questions[1]]: 'Text' }
  equal((await exam.finish(id)).body.code, 'attempt_running', 'nothing stored yet')
  equal((await exam.draft({ ...right, other: 'x', [exam.questions[1]]: 7 }, id)).status, 200, 'saved')
  equal((await exam.start(id)).body.assessment.attempt.answers, { [exam.questions[0]]: '0' }, 'only real answers')
  await exam.draft(right, id)
  equal([(await exam.finish(id)).body.code, (await exam.listed()).attempt.id], ['attempt_running', id], 'a fast clock ends nothing')
  equal((await exam.draft({ [exam.questions[1]]: 'x'.repeat(100_001) }, id)).status, 413, 'too long')
  equal((await exam.draft(right, id, await person('student'))).status, 403, 'a stranger')
  await exam.wait(605)
  const done = (await exam.finish(id)).body.result
  equal([done.score, done.passed, done.fromDraft, done.gradedAnswers[exam.questions[1]].given], [100, true, true, 'Text'], 'finished from the draft')
  equal((await exam.submit({}, id)).body.result, done, 'a blank device changes nothing')
  equal([(await exam.draft({}, id)).status, (await exam.draft({}, id)).body.code], [409, 'attempt_ended'], 'closed')

  const left = (await exam.start()).body.assessment.attempt.id
  await exam.draft(right, left)
  await exam.wait(631)
  equal((await exam.draft({}, left)).body.code, 'attempt_ended', 'too late for a draft')
  equal([(await exam.listed()).attemptCount, (await rows('select status,score from assessment_attempts where id=$1', [left]))[0]],
    [2, { status: 'submitted', score: 100 }], 'opening the list settles it')

  const words = await examCourse([essay])
  await words.draft({ [words.questions[0]]: 'My essay' }, (await words.start()).body.assessment.attempt.id)
  await words.wait(640)
  equal((await words.listed()).awaitingReview, true, 'an essay')
})


test('deleting an account needs the current password, and keeps financial records', async () => {
  const user = await person('student')
  for (const body of [undefined, {}, { password: 123 }, { password: null }]) {
    equal((await call('DELETE', '/account', body, user)).status, 422, JSON.stringify(body))
  }
  equal((await call('DELETE', '/account', { password: 'wrong-password' }, user)).status, 400, 'wrong password')
  equal((await call('DELETE', '/account', { password: PASSWORD }, user)).status, 204, 'self delete')
  equal((await rows('select id from profiles where id=$1', [user.id])).length, 0, 'no orders: hard delete')
  equal((await call('GET', '/me', undefined, user)).status, 401, 'session gone')

  const { id: course, exam } = await paidCourse()
  const ordered = await person('student')
  const adminOrdered = await person('student')
  const orderId = await buy(ordered, course)
  await buy(adminOrdered, course)
  await rows("insert into certificates(user_id,course_id,instructor_id,verification_code) values($1,$2,$3,'CERT-DELETE')", [ordered.id, course, teacher.id])
  await rows("insert into reviews(course_id,user_id,user_name,rating,text) values($1,$2,'N',5,'Great')", [course, ordered.id])
  await rows('insert into assessment_attempts(assessment_id,user_id,score,passed) values($1,$2,100,true)', [exam, ordered.id])
  await rows('insert into user_preferences(user_id) values($1)', [ordered.id])
  await rows('insert into wishlist(user_id,course_id) values($1,$2)', [ordered.id, course])
  await rows('insert into cart_items(user_id,course_id) values($1,$2)', [ordered.id, course])
  await rows("insert into notifications(user_id,title,message) values($1,'T','M')", [ordered.id])
  await rows("update orders set refund_status='partial', refunds_processed='{\"R1\":100}' where id=$1", [orderId])
  const avatar = `${HOST}/storage/v1/object/public/avatars/${ordered.id}/old.png`
  await rows('update profiles set avatar=$2, title=$3, bio=$4, skills=array[$5], headline=$6, website=$7 where id=$1',
    [ordered.id, avatar, 'Dr', 'Bio', 'Skill', 'Headline', 'https://example.test'])
  storageRequests.length = 0
  equal((await call('DELETE', '/account', { password: PASSWORD }, ordered)).status, 204, 'ordered self delete')
  const retained = (await rows('select * from profiles where id=$1', [ordered.id]))[0]
  equal([retained.email, retained.name, retained.role, retained.is_active, retained.email_confirmed, retained.password_hash,
    retained.avatar, retained.title, retained.bio, retained.skills, retained.headline, retained.website,
    retained.confirmation_token_hash, retained.confirmation_token_expires_at, retained.pending_email,
    retained.reset_token_hash, retained.reset_token_expires_at],
    [`deleted-${ordered.id}@deleted.hamaacademy.invalid`, 'Deleted user', 'student', false, false, '', null, null, null, [], null, null,
      null, null, null, null, null], 'anonymised profile')
  for (const [table, value] of [['enrollments', 0], ['certificates', 0], ['reviews', 0], ['assessment_attempts', 0],
    ['user_preferences', 0], ['wishlist', 0], ['cart_items', 0], ['notifications', 0], ['user_sessions', 0]] as const) {
    equal((await rows(`select count(*)::int as n from ${table} where user_id=$1`, [ordered.id]))[0].n, value, table)
  }
  const keptOrder = await orderRow(orderId)
  equal([keptOrder.user_id, keptOrder.refund_status, keptOrder.refunds_processed],
    [ordered.id, 'partial', { R1: 100 }], 'order kept')
  equal((await rows('select count(*)::int as n from order_items where order_id=$1', [orderId]))[0].n, 1, 'order items kept')
  equal(storageRequests.some((r) => r.method === 'DELETE' && JSON.stringify(r).includes(`${ordered.id}/old.png`)), true, 'old avatar removed')
  equal((await call('GET', '/me', undefined, ordered)).status, 401, 'old session invalid')
  equal((await login(ordered.email, PASSWORD)).status, 401, 'old email cannot sign in')

  equal((await call('DELETE', `/admin/users/${adminOrdered.id}`, undefined, admin)).status, 204, 'admin delete ordered user')
  equal((await rows('select count(*)::int as n from profiles where id=$1', [adminOrdered.id]))[0].n, 1, 'profile retained')
  equal((await rows('select count(*)::int as n from orders where user_id=$1 and status=\'completed\'', [adminOrdered.id]))[0].n, 1, 'orders kept')
  equal((await rows('select count(*)::int as n from enrollments where user_id=$1', [adminOrdered.id]))[0].n, 0, 'enrollments removed')

  const owner = await person('instructor')
  await newCourse(owner.token)
  await rows("insert into orders(user_id,total,status,payment_method) values($1,0,'completed','free')", [owner.id])
  equal((await call('DELETE', '/account', { password: PASSWORD }, owner)).body.code, 'USER_OWNS_COURSES', 'owner self delete blocked')
  equal((await call('DELETE', `/admin/users/${owner.id}`, undefined, admin)).body.code, 'USER_OWNS_COURSES', 'owner admin delete blocked')
  equal((await rows('select count(*)::int as n from profiles where id=$1', [owner.id]))[0].n, 1, 'owner retained')
})

test('old PBKDF2 hashes still verify and are rehashed on login', async () => {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(PASSWORD), 'PBKDF2', false, ['deriveBits'])
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256))
  const b64 = (bytes: Uint8Array) => btoa([...bytes].map((b) => String.fromCharCode(b)).join(''))
  const oldHash = `pbkdf2$100000$${b64(salt)}$${b64(bits)}`
  const user = await person('student', { password_hash: oldHash })
  equal((await login(user.email, PASSWORD)).status, 200, 'old hash accepted')
  const updated = (await rows('select password_hash from profiles where id=$1', [user.id]))[0].password_hash
  equal([updated.startsWith('pbkdf2$600000$'), updated !== oldHash], [true, true], 'rehashed to current')
  equal((await login(user.email, PASSWORD)).status, 200, 'new hash accepted')
})

test('per-IP login and forgot-password caps apply across accounts', async () => {
  const ip = '203.0.113.90'
  const user = await person('student')
  await rows("insert into auth_throttle(key,hits,expires_at) values($1,50,now()+interval '15 minutes') on conflict(key) do update set hits=50,expires_at=excluded.expires_at",
    [await throttleKey('login-ip', ip)])
  const blocked = await login(user.email, PASSWORD, ip)
  equal([blocked.status, blocked.body.code, blocked.retry > 0 && blocked.retry <= 900], [429, 'RATE_LIMITED', true], 'login ip cap')
  equal((await login(user.email, PASSWORD, '203.0.113.92')).status, 200, 'another ip')

  const forgotIp = '203.0.113.91'
  await rows("insert into auth_throttle(key,hits,expires_at) values($1,20,now()+interval '1 hour') on conflict(key) do update set hits=20,expires_at=excluded.expires_at",
    [await throttleKey('forgot-ip', forgotIp)])
  const forgot = await call('POST', '/forgot-password', { email: user.email }, { ip: forgotIp })
  equal([forgot.status, forgot.body.code, forgot.retry > 0], [429, 'RATE_LIMITED', true], 'forgot ip cap')
})

test('a failed email leaves the previous token working', async () => {
  const pending = await person('student', { email_confirmed: false })
  mail.length = 0
  equal((await call('POST', '/resend-confirmation', { email: pending.email, password: PASSWORD }, { ip: '203.0.113.120' })).status, 200, 'resend')
  const signupToken = mail[0].token
  await rows('delete from auth_throttle where key=$1', [await throttleKey('mail-recent:signup', pending.email)])
  mailDown = true
  const failedResend = await call('POST', '/resend-confirmation', { email: pending.email, password: PASSWORD }, { ip: '203.0.113.121' })
  mailDown = false
  equal(failedResend.status, 503, 'resend failed')
  equal((await call('POST', '/verify-email', { token: signupToken })).status, 200, 'previous signup token works')

  const recovery = await person('student')
  mail.length = 0
  await call('POST', '/forgot-password', { email: recovery.email }, { ip: '203.0.113.122' })
  const resetToken = mail[0].token
  await rows('delete from auth_throttle where key=$1', [await throttleKey('mail-recent:recovery', recovery.email)])
  mailDown = true
  const failedForgot = await call('POST', '/forgot-password', { email: recovery.email }, { ip: '203.0.113.123' })
  mailDown = false
  equal([failedForgot.status, JSON.stringify(failedForgot.body)], [200, JSON.stringify({ message: 'If that email exists, a reset link has been sent.' })], 'generic forgot failure')
  equal((await call('POST', '/reset-password', { token: resetToken, password: 'new-reset-password' })).status, 200, 'previous reset token works')

  const changer = await person('student')
  const firstNew = `${crypto.randomUUID()}@x.co`
  const secondNew = `${crypto.randomUUID()}@x.co`
  mail.length = 0
  equal((await call('POST', '/me/email', { newEmail: firstNew, password: PASSWORD }, changer)).status, 200, 'first change')
  const changeToken = mail[0].token
  mailDown = true
  const failedChange = await call('POST', '/me/email', { newEmail: secondNew, password: PASSWORD }, changer)
  mailDown = false
  equal(failedChange.status, 503, 'change failed')
  equal((await call('POST', '/verify-email', { token: changeToken })).status, 200, 'previous change token works')
  equal((await rows('select email,pending_email from profiles where id=$1', [changer.id]))[0],
    { email: firstNew, pending_email: null }, 'first address applied')
})

test('Resend delivery and failures are handled when configured', async () => {
  try {
    Deno.env.set('RESEND_API_KEY', 'test-resend')
    const user = await person('student')
    mail.length = 0
    resendMail.length = 0
    resendDown = false
    const sent = await call('POST', '/forgot-password', { email: user.email }, { ip: '203.0.113.130' })
    equal([sent.status, mail.length, resendMail.length, resendMail[0]?.to], [200, 0, 1, user.email], 'resend delivery')
    equal((await call('POST', '/reset-password', { token: resendMail[0].token, password: 'new-password-resend' })).status, 200, 'resend token works')

    resendMail.length = 0
    resendDown = true
    const failed = await call('POST', '/register', { ageGroup: 'adult', name: 'N', email: `${crypto.randomUUID()}@x.co`, password: PASSWORD }, { ip: '203.0.113.131' })
    resendDown = false
    equal([failed.status, failed.body.code, JSON.stringify(failed.body).includes('secret'), resendMail.length],
      [503, 'EMAIL_FAILED', false, 0], 'resend failure is generic')
  } finally {
    resendDown = false
    Deno.env.delete('RESEND_API_KEY')
  }
})

test('avatar uploads validate base64, size and magic bytes, and replace old objects', async () => {
  const user = await person('student')
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')
  equal((await call('POST', '/me/avatar', { dataUrl: dataUrl('image/svg+xml', svg) }, user)).status, 422, 'svg declared')
  equal((await call('POST', '/me/avatar', { dataUrl: dataUrl('image/png', svg) }, user)).status, 422, 'svg as png')
  equal((await call('POST', '/me/avatar', { dataUrl: 'data:image/png;base64,!!!!' }, user)).status, 422, 'malformed base64')
  equal((await call('POST', '/me/avatar', { dataUrl: `data:image/png;base64,${'A'.repeat(2_800_000)}` }, user)).status, 413, 'oversize before decode')
  storageRequests.length = 0
  let previousPath = ''
  for (const [mime, bytes, ext] of [['image/png', PNG_BYTES, 'png'], ['image/jpeg', JPEG_BYTES, 'jpg'],
    ['image/gif', GIF_BYTES, 'gif'], ['image/webp', WEBP_BYTES, 'webp']] as const) {
    const r = await call('POST', '/me/avatar', { dataUrl: dataUrl(mime, bytes) }, user)
    equal([r.status, r.body.avatar.endsWith(`.${ext}`)], [200, true], mime)
    if (previousPath) {
      equal(storageRequests.some((request) => request.method === 'DELETE' && JSON.stringify(request).includes(previousPath)),
        true, `old ${ext} removed`)
    }
    previousPath = r.body.avatar.split('/avatars/')[1]
  }
})

test('email lookups ignore case and legacy mixed-case profiles work', async () => {
  const raw = `Mixed.${crypto.randomUUID().slice(0, 8)}@X.co`
  const user = await person('student', { email: raw })
  equal((await login(raw.toLowerCase(), PASSWORD)).status, 200, 'login lower case')
  equal((await call('POST', '/register', { ageGroup: 'adult', name: 'N', email: raw.toUpperCase(), password: PASSWORD }, { ip: '203.0.113.200' })).status, 409, 'duplicate differs by case')
  mail.length = 0
  await call('POST', '/forgot-password', { email: raw.toUpperCase() }, { ip: '203.0.113.201' })
  equal(mail.length, 1, 'reset sent for mixed case')
  equal((await call('POST', '/reset-password', { token: mail[0].token, password: 'new-password-case' })).status, 200, 'reset by mixed case')
  equal((await rows("select indexname from pg_indexes where schemaname='public' and indexname='profiles_email_lower_idx'")).length, 1, 'lower email index')
})

test('admin enum filters ignore invalid values', async () => {
  const users = await call('GET', '/admin/users?role=junk', undefined, admin)
  const allUsers = await call('GET', '/admin/users?perPage=100', undefined, admin)
  const students = await call('GET', '/admin/users?role=student&perPage=100', undefined, admin)
  equal([users.status, users.body.total, users.body.total === allUsers.body.total], [200, allUsers.body.total, true], 'invalid role ignored')
  equal(students.body.users.every((u: Row) => u.role === 'student'), true, 'valid role filters')
  const courses = await call('GET', '/admin/courses?status=junk', undefined, admin)
  const allCourses = await call('GET', '/admin/courses', undefined, admin)
  equal([courses.status, courses.body.total, courses.body.total === allCourses.body.total], [200, allCourses.body.total, true], 'invalid course status ignored')
  equal([(await call('GET', '/admin/instructors/detailed?status=junk', undefined, admin)).status,
    (await call('GET', '/admin/users?status=junk', undefined, admin)).status], [200, 200], 'invalid status ignored')
})

test('database failures never leak details from handlers', async () => {
  const cases: [string, string, string, { token?: string; ip?: string } | undefined][] = [
    ['platform_settings', 'GET', '/settings', undefined],
    ['categories', 'GET', '/categories', undefined],
    ['courses', 'GET', '/courses', undefined],
    ['enrollments', 'GET', '/me/enrollments', teacher],
    ['notifications', 'GET', '/me/notifications', teacher],
    ['certificates', 'GET', '/me/certificates', teacher],
    ['orders', 'GET', '/admin/payments', admin],
    ['orders', 'GET', '/admin/reports', admin],
    ['assessment_attempts', 'GET', '/admin/assessment-attempts', admin]
  ]
  for (const [table, method, path, who] of cases) {
    brokenTable = table
    try {
      const r = await call(method, path, undefined, who)
      equal([r.status, JSON.stringify(r.body).includes('secret')], [500, false], `${path} ${table}`)
    } finally { brokenTable = '' }
  }
})
