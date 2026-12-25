import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { EARLIER, LATER, openDatabase } from './database.mjs'
import { authorCourseStatus } from '../supabase/functions/auth/rules.ts'

const UPSTREAM = EARLIER.filter(file => !/\/2026122[5-8]/.test(file))
const NEW = [...EARLIER, ...LATER].filter(file => /\/2026122[5-8]/.test(file))
const empty = { sections: [], objectives: [], requirements: [], faqs: [], assessments: [] }
const curriculum = (titles, exams = 0) => ({
  ...empty,
  sections: [{ id: crypto.randomUUID(), title: 'S', lessons: titles.map(title => ({ id: crypto.randomUUID(), title, type: 'video', duration: 1 })) }],
  assessments: Array.from({ length: exams }, () => ({ id: crypto.randomUUID(), title: 'E', passingScore: 50, retakeLimit: 9, timeLimit: 5,
    questions: [{ id: crypto.randomUUID(), type: 'mc', question: 'Q', options: ['a', 'b'], answer: '0' }] }))
})

test('every migration is listed for the tests, in order', async () => {
  const files = (await readdir('supabase/migrations')).sort().map(file => `supabase/migrations/${file}`)
  assert.deepEqual(['schema.sql', ...files], [...EARLIER, ...LATER])
})

test('save_curriculum applies the author status rule to the locked course', async t => {
  const { db, one, profile, author, course } = await openDatabase(t)
  const admin = await profile('admin'), id = await course()
  await db.exec('set role service_role')
  const statuses = ['published', 'draft', 'pending', 'approved', 'archived']
  const save = async (actor, stored, patch) => {
    await one('update courses set status=$2 where id=$1', [id, stored])
    await one('select save_curriculum($1,$2,$3,$4)', [id, actor, patch, empty])
    return (await one('select status from courses where id=$1', [id])).status
  }
  for (const [actor, role] of [[author, 'instructor'], [admin, 'admin']]) {
    // The previous Edge Function does not send the flag; the stored role decides.
    for (const flag of [{ actor_is_admin: role === 'admin' }, {}]) {
      for (const stored of statuses) {
        for (const status of statuses) {
          assert.equal(await save(actor, stored, { ...flag, status }), authorCourseStatus(role, status, stored) ?? stored,
            `${role} ${JSON.stringify(flag)}: ${stored} -> ${status}`)
        }
        assert.equal(await save(actor, stored, flag), stored, `${role}: no status sent`)
      }
    }
  }
  assert.equal(await save(author, 'draft', { actor_is_admin: true, status: 'published' }), 'pending', 'the flag grants nothing')
  assert.equal(await save(admin, 'draft', { actor_is_admin: false, status: 'published' }), 'pending', 'the flag can withhold')
})

test('the new migrations apply to a database in use, repeatedly', async t => {
  const { db, all, one, apply, profile, course, author, category } = await openDatabase(t, UPSTREAM)
  const [learner, finished, refunded] = [await profile(), await profile(), await profile()]
  const [paid, free, draft] = [await course(100), await course(0), await course(50)]
  await one("update courses set status='draft' where id=$1", [draft])
  await one('update courses set has_certificate=true where id=$1', [paid])
  const body = curriculum(['One', 'Two'], 1), lessons = body.sections[0].lessons.map(l => l.id)
  await one("select save_curriculum($1,$2,'{}',$3)", [paid, author, body])
  const buy = async (user, id, ref) => {
    const order = await one('select * from start_order($1,$2,$3)', [user, [id], ref])
    if (ref) await one('select fulfill_order($1,$2,$3)', [order.id, ref, order.total * 100])
    return order.id
  }
  const order = await buy(learner, paid, 'r1')
  await buy(finished, paid, 'r2')
  await one("update orders set status='refunded' where id=$1", [await buy(refunded, paid, 'r3')])
  await buy(learner, free, null)
  await one('select * from start_order($1,$2,$3)', [refunded, [free], null])
  await one('select record_progress($1,$2,$3,null)', [learner, paid, lessons.slice(0, 1)])
  await one('select record_progress($1,$2,$3,null)', [finished, paid, lessons])
  await one("select record_attempt($1,$2,'{}',100)", [finished, body.assessments[0].id])
  await one("insert into course_faqs(course_id,question,answer) values($1,'Q','A')", [paid])

  const tables = ['profiles', 'categories', 'courses', 'course_sections', 'lessons', 'orders', 'order_items', 'enrollments',
    'certificates', 'assessments', 'assessment_attempts', 'course_faqs']
  const contents = async () => Object.fromEntries(await Promise.all(tables.map(async name => [name, await all(`select * from ${name} order by id`)])))
  // Everything in the upstream columns except the counters 0005 recounts, and update timestamps.
  const comparable = (after, before) => Object.fromEntries(tables.map(name => [name, after[name].map((row, i) =>
    Object.fromEntries(Object.keys(before[name][i]).filter(k => !/_count$|^updated_at$/.test(k)).map(k => [k, row[k]])))]))
  const functions = () => all(`select oid::regprocedure::text as name, md5(prosrc) as body, proacl::text as acl
    from pg_proc where pronamespace='public'::regnamespace order by 1`)

  const before = await contents()
  await apply(NEW)
  const once = await contents(), installed = await functions()
  for (const name of tables) assert.equal(once[name].length, before[name].length, name)
  assert.deepEqual(comparable(once, before), comparable(before, before))
  assert.equal((await one('select order_id from enrollments where user_id=$1 and course_id=$2', [learner, paid])).order_id, order)

  await apply(NEW)
  assert.deepEqual(await contents(), once, 'the whole sequence again')
  assert.deepEqual(await functions(), installed)
  for (const file of NEW) await apply([file, file])
  assert.deepEqual(await contents(), once, 'each file twice in a row')
  assert.deepEqual(await functions(), installed)
  assert.equal(installed.filter(f => f.name.startsWith('save_curriculum(')).length, 1, 'no second overload')

  // 0001 alone, run last, must not bring back its older record_progress.
  await apply(NEW.slice(0, 1))
  assert.deepEqual(await functions(), installed)
  await db.exec('set role service_role')
  body.sections[0].lessons.push({ id: crypto.randomUUID(), title: 'Three', type: 'video', duration: 1 })
  await one("select save_curriculum($1,$2,'{}',$3)", [paid, author, body])
  await one("update courses set status='draft' where id=$1", [paid])
  const progress = user => one('select status,progress from record_progress($1,$2,$3,null)', [user, paid, []])
  assert.deepEqual(await progress(finished), { status: 'completed', progress: 100 }, 'permanent, and unpublished')
  assert.deepEqual(await progress(learner), { status: 'active', progress: 33 })
  assert.equal((await one('select course_count as n from categories where id=$1', [category])).n, 1)
})

test('a refund ends learning on a published or unpublished course', async t => {
  const { db, one, profile, course, author } = await openDatabase(t)
  await db.exec('set role service_role')
  for (const status of ['published', 'draft']) {
    const user = await profile(), id = await course(100), body = curriculum(['One'], 1)
    await one('update courses set has_certificate=true where id=$1', [id])
    await one("select save_curriculum($1,$2,'{}',$3)", [id, author, body])
    const ref = crypto.randomUUID()
    const order = await one('select * from start_order($1,$2,$3)', [user, [id], ref])
    await one('select fulfill_order($1,$2,10000)', [order.id, ref])
    const progress = () => one('select * from record_progress($1,$2,$3,null)', [user, id, [body.sections[0].lessons[0].id]])
    const attempt = () => one("select record_attempt($1,$2,'{}',100)", [user, body.assessments[0].id])
    await one('update courses set status=$2 where id=$1', [id, status])
    assert.equal((await progress()).status, 'completed', status)
    await one('select refund_order($1)', [order.id])
    await assert.rejects(progress(), /no rows/, status)
    await assert.rejects(attempt(), /Enrollment required/, status)
    assert.equal((await one('select count(*)::int as n from certificates where user_id=$1', [user])).n, 0)
  }
})
