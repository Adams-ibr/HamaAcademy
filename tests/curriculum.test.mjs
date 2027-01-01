import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from './database.mjs'

test('saving a course', async t => {
  const { db, all, one, profile, course, author, category } = await openDatabase(t)
  await db.exec('set role service_role')
  const id = await course(0)
  const uuid = () => crypto.randomUUID()
  const lesson = title => ({ id: uuid(), title, type: 'video', duration: 5 })
  const exam = title => ({ id: uuid(), title, timeLimit: 30, passingScore: 70, retakeLimit: 3,
    questions: [{ id: uuid(), type: 'mc', question: 'Q', options: ['a', 'b'], answer: '0' }] })
  const draft = {
    sections: [{ id: uuid(), title: 'Section', lessons: [lesson('One'), lesson('Two')] }],
    objectives: ['Learn'], requirements: [],
    faqs: ['c', 'a', 'b'].map(q => ({ q, a: q })), assessments: ['Z', 'A', 'M'].map(exam)
  }
  const save = (body, patch = {}) => one('select save_curriculum($1,$2,$3,$4)', [id, author, patch, body])
  const revision = async () => (await one('select content_revision as n from courses where id=$1', [id])).n
  const titles = async table => (await all(`select ${table === 'course_faqs' ? 'question' : 'title'} as x from ${table} where course_id=$1 order by position,id`, [id])).map(r => r.x)

  await t.test('FAQs and assessments keep the order they were saved in', async () => {
    await save(draft)
    assert.deepEqual(await titles('course_faqs'), ['c', 'a', 'b'])
    assert.deepEqual(await titles('assessments'), ['Z', 'A', 'M'])
    draft.faqs.reverse()
    draft.assessments.reverse()
    await save(draft)
    assert.deepEqual(await titles('course_faqs'), ['b', 'a', 'c'])
    assert.deepEqual(await titles('assessments'), ['M', 'A', 'Z'])
  })

  await t.test('a stale save writes nothing', async () => {
    const seen = await revision()
    const theirs = structuredClone(draft)
    theirs.sections[0].lessons.push(lesson('Theirs'))
    await save({ ...theirs, revision: seen })
    assert.equal(await revision(), seen + 1)
    const before = await all('select * from lessons order by id')
    const mine = { ...draft, faqs: [], assessments: [], revision: seen }
    await assert.rejects(save(mine, { title: 'Mine' }), error => error.code === 'PT409')
    assert.deepEqual(await all('select * from lessons order by id'), before)
    assert.deepEqual(await titles('course_faqs'), ['b', 'a', 'c'])
    assert.equal((await one('select title from courses where id=$1', [id])).title, 'Course')
    assert.equal(await revision(), seen + 1)
    await save(draft) // Clients that send no revision are not checked.
    assert.equal(await revision(), seen + 2)
  })

  await t.test('repeating a save whose response was lost succeeds without writing', async () => {
    const seen = await revision(), body = { ...draft, revision: seen }
    await save(body, { title: 'Renamed' })
    await save(body, { title: 'Renamed' })
    assert.equal(await revision(), seen + 1)
    const stale = error => error.code === 'PT409'
    await assert.rejects(save(body, { title: 'Different' }), stale)
    await assert.rejects(save({ ...body, faqs: [] }, { title: 'Renamed' }), stale)
    // One behind with the same content, but the revision between was another edit.
    await one("update courses set title='By admin' where id=$1", [id])
    await assert.rejects(save({ ...body, revision: seen + 1 }, { title: 'Renamed' }), stale)
    assert.equal((await one('select title from courses where id=$1', [id])).title, 'By admin')
  })

  await t.test('other edits to the same fields count; counters do not', async () => {
    const seen = await revision()
    await one('update courses set student_count=student_count+1,rating=4 where id=$1', [id])
    assert.equal(await revision(), seen)
    await one("update courses set status='draft' where id=$1", [id])
    assert.equal(await revision(), seen + 1)
    await assert.rejects(save({ ...draft, revision: seen }), error => error.code === 'PT409')
    await one("update courses set status='published' where id=$1", [id])
  })

  await t.test('adding a lesson keeps completed learners completed and recomputes the rest', async () => {
    const [done, halfway] = [await profile(), await profile()]
    const [first, second] = draft.sections[0].lessons
    const progress = (user, lessons) => one('select * from record_progress($1,$2,$3,null)', [user, id, lessons])
    for (const user of [done, halfway]) await one('select start_order($1,$2,null)', [user, [id]])
    assert.equal((await progress(done, [first.id, second.id])).status, 'completed')
    assert.equal((await progress(halfway, [first.id])).progress, 50)
    draft.sections[0].lessons.push(lesson('Three'), lesson('Four'))
    await save(draft)
    const row = user => one('select status,progress from enrollments where user_id=$1', [user])
    assert.deepEqual(await row(done), { status: 'completed', progress: 100 })
    assert.deepEqual(await row(halfway), { status: 'active', progress: 25 })
    await progress(done, []) // Opening the course again must not reopen it either.
    assert.deepEqual(await row(done), { status: 'completed', progress: 100 })
  })

  await t.test('lessons added after completion do not block the certificate, assessments do', async () => {
    const user = await profile()
    const progress = lessons => one('select * from record_progress($1,$2,$3,null)', [user, id, lessons])
    await one('update courses set has_certificate=true where id=$1', [id])
    await one('select start_order($1,$2,null)', [user, [id]])
    assert.equal((await progress([draft.sections[0].lessons[0].id])).certificate_issued, false)
    const done = await progress(draft.sections[0].lessons.map(l => l.id))
    assert.deepEqual([done.status, done.certificate_issued], ['completed', false])
    draft.sections[0].lessons.push(lesson('Five'))
    await save(draft)
    assert.equal((await progress([])).certificate_issued, false)
    const issued = []
    // One without questions cannot be taken, so it is not asked for.
    draft.assessments.push({ ...exam('Empty'), questions: [] })
    await save(draft)
    for (const { id: exam } of draft.assessments.slice(0, 3)) {
      issued.push(!!(await one("select record_attempt($1,$2,'{}',100) as r", [user, exam])).r.certificate_id)
    }
    assert.deepEqual(issued, [false, false, true])
    await one('delete from enrollments where user_id=$1', [user])
  })

  await t.test('counters follow enrollments and publication', async () => {
    const counts = () => one(`select c.student_count as course,p.student_count as teacher,p.course_count as courses,g.course_count as category
      from courses c join profiles p on p.id=c.instructor_id join categories g on g.id=c.category_id where c.id=$1`, [id])
    assert.deepEqual(await counts(), { course: 2, teacher: 2, courses: 1, category: 1 })
    await one('delete from enrollments where id=(select id from enrollments limit 1)')
    await one("update courses set status='archived' where id=$1", [id])
    assert.deepEqual(await counts(), { course: 1, teacher: 1, courses: 0, category: 0 })
    assert.equal((await one('select count(*)::int as n from courses where category_id=$1', [category])).n, 1)
  })
})

test('a course preview video saves and canonicalises signed upload links', async t => {
  const { db, one, course, author } = await openDatabase(t)
  await db.exec('set role service_role')
  const id = await course(0)
  const signed = `https://project.supabase.co/storage/v1/object/sign/course-media/${id}/user/preview.mp4?token=abc.def`
  const draft = { sections: [], objectives: [], requirements: [], faqs: [], assessments: [] }
  await one('select save_curriculum($1,$2,$3,$4)', [id, author, { preview_video: signed }, draft])
  const row = await one('select preview_video from courses where id=$1', [id])
  assert.equal(row.preview_video, `https://project.supabase.co/storage/v1/object/public/course-media/${id}/user/preview.mp4`)
})
