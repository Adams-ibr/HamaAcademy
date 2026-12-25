import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from './database.mjs'

const MIGRATION = 'supabase/migrations/202612260002_admin_guard_and_forum.sql'

test('the last admin able to sign in cannot be demoted, suspended or deleted', async t => {
  const { db, one, all, apply, profile } = await openDatabase(t)
  await apply([MIGRATION]) // safe to repeat
  const admin = async (confirmed = true) => {
    const id = await profile('admin')
    await one('update profiles set email_confirmed=$2 where id=$1', [id, confirmed])
    return id
  }
  const [first, second] = [await admin(), await admin()]
  await admin(false) // cannot sign in, so does not count
  await db.exec('set role service_role')
  const refused = { code: 'PT409' }
  await assert.rejects(all("update profiles set role='student' where role='admin'"), refused, 'both at once')
  for (const level of ['repeatable read', 'serializable']) {
    await db.exec(`begin isolation level ${level}`)
    await assert.rejects(one('delete from profiles where id=$1', [second]), { code: '0A000' }, level)
    await db.exec(`rollback; begin isolation level ${level}`)
    await one("update profiles set name='Same role', role=role where id=$1", [second])
    await db.exec('commit')
  }
  await one("update profiles set role='student' where id=$1", [second])
  for (const change of ["update profiles set role='support' where id=$1", 'update profiles set is_active=false where id=$1', 'delete from profiles where id=$1']) {
    await assert.rejects(one(change, [first]), refused, change)
  }
  await one("update profiles set name='Renamed', role='admin', is_active=true where id=$1", [first])
  await one('update profiles set is_active=false where id=$1', [second]) // not an admin any more
  await one("update profiles set role='admin' where id=$1", [second])
  await assert.rejects(one('delete from profiles where id=$1', [first]), refused, 'the other admin is suspended')
  await one('update profiles set is_active=true where id=$1', [second])
  await one('delete from profiles where id=$1', [first])
  await assert.rejects(one('delete from profiles where id=$1', [second]), refused, 'last one left')
})

test('enrolled learners and the author keep the forum of an unpublished course', async t => {
  const { db, one, profile, course, author } = await openDatabase(t)
  const [learner, finished, stranger] = [await profile(), await profile(), await profile()]
  const id = await course(), empty = await course()
  await one("insert into enrollments(user_id,course_id,status) values($1,$3,'active'),($2,$3,'completed')", [learner, finished, id])
  await db.exec('set role service_role')
  const forum = async (user, action = null, data = {}) => (await one('select course_forum($1,$2,$3) as r', [user, action, data])).r
  assert.deepEqual((await forum(author)).courses.map(c => c.id).sort(), [id, empty].sort())
  for (const status of ['draft', 'archived']) {
    await one("update courses set status=$1::text::course_status", [status])
    const topic = (await forum(learner, 'post', { courseId: id, title: status, body: 'Q' })).topics.find(x => x.title === status)
    for (const who of [finished, author]) await forum(who, 'reply', { discussionId: topic.id, body: 'A' })
    assert.equal((await forum(learner)).topics.find(x => x.id === topic.id).answers.length, 2)
    assert.deepEqual((await forum(author)).courses.map(c => c.id), [id], 'a course nobody joined stays hidden')
    assert.deepEqual(await forum(stranger), { courses: [], topics: [] })
    await assert.rejects(forum(stranger, 'post', { courseId: id, title: 'T', body: 'B' }), /membership/)
    await assert.rejects(forum(stranger, 'reply', { discussionId: topic.id, body: 'B' }), /membership/)
    await assert.rejects(one('select start_order($1,array[$2::uuid],$3)', [stranger, id, 'r']), /Invalid course/)
  }
  await one('delete from enrollments where user_id=$1', [learner]) // as a refund does
  assert.deepEqual((await forum(learner)).courses, [])
  const { run } = await one("select has_function_privilege('anon','course_forum(uuid,text,jsonb)','execute') as run")
  assert.equal(run, false)
})
