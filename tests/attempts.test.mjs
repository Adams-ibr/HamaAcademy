import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from './database.mjs'

test('one open attempt for a learner, whose clock and limit the database keeps', async t => {
  const { db, all, one, profile, course, author } = await openDatabase(t)
  const [id, learner, other] = [await course(), await profile(), await profile()]
  const exam = { id: crypto.randomUUID(), title: 'E', passingScore: 50, retakeLimit: 2, timeLimit: 10, questions: [] }
  const save = () => one("select save_curriculum($1,$2,'{}',$3)", [id, author,
    { sections: [], objectives: [], requirements: [], faqs: [], assessments: [exam] }])
  await save()
  await one('insert into enrollments(user_id,course_id) values($1,$2)', [learner, id])
  await db.exec('set role service_role')
  const start = async (user = learner) => (await one('select start_attempt($1,$2) as r', [user, exam.id])).r
  const record = async (score, attempt = null, answers = {}, required = false) =>
    (await one('select record_attempt($1,$2,$3,$4,$5,false,$6) as r', [learner, exam.id, answers, score, attempt, required])).r

  await assert.rejects(start(other), /Enrollment required/)
  const first = await start()
  assert.equal(first.remaining, 600)
  exam.timeLimit = 60
  await save()
  assert.deepEqual((await start()).deadline, first.deadline, 'an edit does not move a running clock')
  await assert.rejects(one("insert into assessment_attempts(user_id,assessment_id,status) values($1,$2,'open')", [learner, exam.id]), /one_open/)
  await assert.rejects(one('select record_attempt($1,$2,$3,100,$4)', [other, exam.id, {}, first.id]), /Enrollment required/)

  await one("update assessment_attempts set deadline=now()-interval '31 seconds'")
  assert.equal((await record(100, first.id, { q: '1' })).status, 'expired')
  assert.equal((await record(100, first.id, { q: '2' })).status, 'expired')
  assert.deepEqual(await all('select status,score,passed,answers from assessment_attempts'), [{ status: 'expired', score: 0, passed: false, answers: { q: '1' } }])

  await assert.rejects(record(100, null, {}, true), /not started/)
  const second = await start()
  const stored = await record(100, second.id)
  assert.equal(stored.passed, true)
  assert.deepEqual(await record(0, second.id), stored, 'a repeated submission changes nothing')
  await assert.rejects(start(), /limit reached/)
  await assert.rejects(record(100), /limit reached/)

  // The previous Edge Function: four parameters, no start.
  await one('delete from assessment_attempts')
  assert.equal((await one("select record_attempt(p_user=>$1,p_assessment=>$2,p_answers=>'{}',p_score=>40) as r", [learner, exam.id])).r.passed, false)
  assert.equal((await one('select status from assessment_attempts')).status, 'submitted')
  const granted = await one("select has_function_privilege('anon','start_attempt(uuid,uuid,uuid)','execute') as start, has_function_privilege('authenticated','record_attempt(uuid,uuid,jsonb,int,uuid,boolean,boolean,boolean)','execute') as record")
  assert.deepEqual(granted, { start: false, record: false })
})

test('overdue attempts are settled from their drafts, also after a refund', async t => {
  const { db, all, one, profile, course, author } = await openDatabase(t)
  const id = await course()
  const exam = { id: crypto.randomUUID(), title: 'E', passingScore: 50, retakeLimit: 1, timeLimit: 10,
    questions: [{ id: crypto.randomUUID(), type: 'mc', question: 'Q', options: ['a', 'b'], answer: '0' }] }
  const lesson = crypto.randomUUID()
  await one("select save_curriculum($1,$2,'{}',$3)", [id, author, { objectives: [], requirements: [], faqs: [], assessments: [exam],
    sections: [{ id: crypto.randomUUID(), title: 'S', lessons: [{ id: lesson, title: 'L', type: 'video', duration: 1 }] }] }])
  await one('update courses set has_certificate=true where id=$1', [id])
  await db.exec('set role service_role')
  const [passed, failed, blank, gone, early] = await Promise.all(Array.from({ length: 5 }, () => profile()))
  for (const [user, score] of [[passed, 80], [failed, 20], [blank, null], [gone, 90], [early, 90]]) {
    await one('insert into enrollments(user_id,course_id) values($1,$2)', [user, id])
    await one('select record_progress($1,$2,$3,null)', [user, id, [lesson]])
    const { r } = await one('select start_attempt($1,$2) as r', [user, exam.id])
    if (score !== null) await one("select save_draft($1,$2,$3,$4,$5,false)", [user, exam.id, r.id, { q: String(score) }, score])
    assert.equal((await one('select certificate_id as c from enrollments where user_id=$1', [user])).c, null, 'a draft certifies nothing')
  }
  await one('delete from enrollments where user_id=$1', [gone])
  await one("update assessment_attempts set deadline=now()-interval '31 seconds' where user_id<>$1", [early])
  await one('select settle_attempts($1)', [failed])
  assert.equal((await one("select count(*)::int as n from assessment_attempts where status='open'")).n, 4, 'one learner only')
  await one('select settle_attempts()')
  const row = user => one(`select t.status,t.score,t.passed,t.from_draft as draft,exists(select from certificates c where c.user_id=t.user_id) as certified
    from assessment_attempts t where t.user_id=$1`, [user])
  assert.deepEqual(await Promise.all([passed, failed, blank, gone, early].map(row)), [
    { status: 'submitted', score: 80, passed: true, draft: true, certified: true },
    { status: 'submitted', score: 20, passed: false, draft: true, certified: false },
    { status: 'expired', score: 0, passed: false, draft: false, certified: false },
    { status: 'submitted', score: 90, passed: true, draft: true, certified: false },
    { status: 'open', score: 0, passed: false, draft: false, certified: false }
  ])
  assert.equal((await all('select draft from assessment_attempts where draft is not null')).length, 1)
})
