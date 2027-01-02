import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { correctAnswer, matchesPayment, publicPreview } from '../supabase/functions/auth/rules.ts'

test('grade exact option indices and reject partial, duplicate and blank answers', () => {
  assert.ok(correctAnswer('multi', '1|10', ['10', '1']))
  assert.ok(!correctAnswer('multi', '10', ['1']))
  assert.ok(!correctAnswer('multi', '1|2', ['1', '1']))
  assert.ok(!correctAnswer('short', '', ''))
  assert.ok(correctAnswer('truefalse', '0', '0'))
})

test('verify payment currency, amount, reference and status', () => {
  const order = { total: 20.15, payment_reference: 'abc' }
  const payment = { amount: 2015, currency: 'NGN', reference: 'abc', status: 'success' }
  assert.ok(matchesPayment(order, payment))
  for (const change of [{ amount: 20 }, { currency: 'USD' }, { reference: 'def' }, { status: 'pending' }]) {
    assert.ok(!matchesPayment(order, { ...payment, ...change }))
  }
})

test('preview contains only curriculum metadata', () => {
  const summary = { id: 'lesson', title: 'Lesson', type: 'video', duration: 5 }
  const preview = publicPreview({
    assessments: [{ answer: 'private' }],
    sections: [{ lessons: [{ ...summary, content: 'private', videoUrl: 'private', resourceUrl: 'private' }] }]
  })
  assert.equal(preview.assessments, undefined)
  assert.deepEqual(preview.sections[0].lessons, [summary])
})

test('Academy migrations on a fresh database', async t => {
  const db = new PGlite({ extensions: { pgcrypto } })
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
    create schema storage; create table storage.buckets(id text, public boolean);
    insert into storage.buckets values ('course-media', true);
    alter table storage.buckets add primary key(id), add name text, add file_size_limit bigint, add allowed_mime_types text[];
    alter default privileges grant all on tables to anon, authenticated;
  `)
  for (const file of ['schema.sql', 'supabase/migrations/202612220001_phase_one.sql', 'supabase/migrations/202612220002_learning.sql', 'supabase/migrations/202612240001_edge_access.sql',
    'supabase/migrations/202612250001_roles_and_accounts.sql', 'supabase/migrations/202612250002_order_integrity.sql', 'supabase/migrations/202612250003_curriculum_revision.sql',
    'supabase/migrations/202612250004_avatars_bucket.sql', 'supabase/migrations/202612250005_catalog_counters.sql',
    'supabase/migrations/202612250006_author_status_in_save.sql', 'supabase/migrations/202612260001_refund_events.sql',
    'supabase/migrations/202612260002_admin_guard_and_forum.sql', 'supabase/migrations/202612270001_legacy_refund_failures.sql',
    'supabase/migrations/202612270002_course_owner_role.sql',
    'supabase/migrations/202612280001_assessment_attempts.sql', 'supabase/migrations/202612280002_effective_price.sql',
    'supabase/migrations/202612290001_brand_color.sql', 'supabase/migrations/202612290002_account_retention.sql',
    'supabase/migrations/202612290003_case_insensitive_email.sql', 'supabase/migrations/202701010001_course_preview_video.sql', 'supabase/migrations/202701010002_course_media_bucket.sql', 'supabase/migrations/202701010003_family.sql', 'supabase/migrations/202701020001_course_thumbnail_bucket.sql']) {
    await db.exec(await readFile(file, 'utf8'))
  }
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0]
  await t.test('Edge Function reads the catalogue without automatic table grants', async () => {
    await db.exec('set role service_role')
    try {
      const row = await one('select catalogue_totals() as totals, (select count(*)::int from categories) as categories')
      assert.equal(row.totals.students, 0)
      assert.equal(row.categories, 0)
    } finally { await db.exec('reset role') }
  })
  const { id: author } = await one("insert into profiles(name,email,role) values('Author','a@example.com','instructor') returning id")
  const { id: student } = await one("insert into profiles(name,email) values('Student','s@example.com') returning id")
  const { id: other } = await one("insert into profiles(name,email) values('Other','o@example.com') returning id")
  const { id: category } = await one("insert into categories(name,slug) values('Cat','cat') returning id")
  const { id: course } = await one(`insert into courses(title,slug,instructor_id,category_id,status,has_certificate,price)
    values('Course','course',$1,$2,'published',true,25) returning id`, [author, category])
  const lesson = { id: crypto.randomUUID(), type: 'video', title: 'One', duration: 5 }
  const draft = {
    sections: [{ id: crypto.randomUUID(), title: 'Section', lessons: [lesson] }],
    objectives: [], requirements: [], faqs: [],
    assessments: [1,2].map(i => ({
      id: crypto.randomUUID(), title: `Exam ${i}`, passingScore: 70, retakeLimit: 1, timeLimit: 30,
      questions: [{ id: crypto.randomUUID(), question: 'Question', type: 'mc', options: ['a','b'], answer: '0' }]
    }))
  }
  const save = (body, actor = author) => one("select save_curriculum($1,$2,'{}',$3)", [course,actor,body])
  const progress = id => one('select * from record_progress($1,$2,array[$3::text],null)', [student,course,id])
  const pass = index => one("select record_attempt($1,$2,'{}',100) as result", [student,draft.assessments[index].id])
  await db.exec('set role service_role')
  await t.test('private data and RPCs are unavailable to public clients', async () => {
    const row = await one(`select has_table_privilege('anon','lessons','select') as lessons,
      has_function_privilege('authenticated','fulfill_order(uuid,text,bigint)','execute') as fulfill`)
    assert.deepEqual(row, { lessons: false, fulfill: false })
    await assert.rejects(save(draft,student), /author required/)
    await save(draft)
  })
  await t.test('paid fulfillment is atomic, price-locked and idempotent', async () => {
    const lists = async user => (await one("select learning_lists($1) as result",[user])).result
    await one("select learning_lists($1,'cart',$2,true)",[student,course])
    await one("select learning_lists($1,'wishlist',$2,true)",[student,course])
    assert.equal((await lists(student)).cart[0].price,25)
    assert.deepEqual(await lists(other),{cart:[],wishlist:[]})
    const start = ref => one('select * from start_order($1,array[$2::uuid],$3)',[student,course,ref])
    await assert.rejects(start(null), /payment required/)
    const order = await start('ref')
    const fulfill = amount => one("select fulfill_order($1,'ref',$2)", [order.id,amount])
    await assert.rejects(fulfill(100), /mismatch/)
    assert.equal((await lists(student)).cart.length,1)
    assert.equal(await one('select * from enrollments'), undefined)
    await db.exec('update courses set price=30')
    await fulfill(2500)
    await fulfill(2500)
    assert.equal((await lists(student)).cart.length,0)
    assert.equal((await lists(student)).wishlist.length,1)
    assert.equal((await one('select sum(price_paid) as total from enrollments')).total,'25.00')
    await assert.rejects(start('again'), /Already enrolled/)
  })
  await t.test('only the seller sees the roster and earnings; refunds and historical splits are respected', async () => {
    const report = async user => (await one("select teaching_report($1) as result",[user])).result
    await db.exec('update platform_settings set instructor_share=50')
    assert.equal((await report(author)).sales[0].earnings,17.5)
    assert.equal((await report(author)).students[0].studentId,student)
    assert.deepEqual(await report(other),{students:[],sales:[]})
    await db.exec("update orders set status='refunded'")
    assert.deepEqual((await report(author)).sales,[])
  })
  await t.test('assignment creation, submission privacy, deadline and grading', async () => {
    const work = async (user,teach,action=null,data={}) =>
      (await one('select course_work($1,$2,$3,$4) as result',[user,teach,action,data])).result
    const input = { courseId:course,title:'Project',points:20 }
    await assert.rejects(work(other,true,'create',input),/owner/)
    const [{id:assignmentId}] = await work(author,true,'create',input)
    const response = {assignmentId,text:'My work'}
    await assert.rejects(work(other,false,'submit',response),/Enrollment/)
    const [{submissions}] = await work(student,false,'submit',response)
    await assert.rejects(work(student,false,'submit',response),/Already submitted/)
    const grade = {submissionId:submissions[0].id,grade:18,feedback:'Great'}
    await assert.rejects(work(other,true,'grade',grade),/owner/)
    await assert.rejects(work(author,true,'grade',{...grade,grade:21}),/range/)
    await work(author,true,'grade',grade)
    assert.equal((await work(student,false))[0].submissions[0].feedback,'Great')
    const [past] = await work(author,true,'create',{...input,deadline:'2020-01-01'})
    await assert.rejects(work(student,false,'submit',{...response,assignmentId:past.id}),/closed/)
    assert.deepEqual(await work(other,false),[])
  })
  await t.test('enrollment-scoped threads and discussions', async () => {
    const mail = async (from,to,text=null) => (await one('select course_mail($1,$2,$3) as result',[from,to,text])).result
    await assert.rejects(mail(other,author,'Hello'),/enrollment/)
    await mail(student,author,'Hello')
    assert.equal((await mail(author,null)).contacts[0].unread,1)
    assert.equal((await mail(author,student,'Reply')).contacts[0].unread,0)
    assert.equal((await mail(student,author)).messages.length,2)
    assert.deepEqual((await mail(other,null)).contacts,[])
    const forum = async (user,action=null,data={}) =>
      (await one('select course_forum($1,$2,$3) as result',[user,action,data])).result
    const topic = (await forum(student,'post',{courseId:course,title:'Help',body:'Question'})).topics[0]
    const answer = {discussionId:topic.id,body:'Response'}
    await assert.rejects(forum(other,'reply',answer),/membership/)
    assert.deepEqual((await forum(other)).topics,[])
    await forum(author,'reply',answer)
    assert.equal((await forum(student)).topics[0].answers[0].author,'Author')
  })
  await t.test('progress and all assessments required; edits preserve attempts and roll back on failure', async () => {
    await assert.rejects(progress('foreign'), /does not belong/)
    assert.equal((await pass(0)).result.certificate_id, null)
    await assert.rejects(pass(0), /limit reached/)
    assert.equal((await progress(lesson.id)).certificate_issued, false)
    lesson.title = 'Revised'
    await save(draft)
    await assert.rejects(save({ ...draft, sections: [], assessments: [] }), /foreign key/)
    assert.equal((await one('select title from lessons')).title,'Revised')
    assert.ok((await pass(1)).result.certificate_id)
    assert.equal((await progress(lesson.id)).progress, 100)
    assert.equal((await one('select count(*)::int as n from certificates')).n,1)
    draft.sections[0].lessons.push({ ...lesson, id: crypto.randomUUID() })
    await save(draft)
    // This learner had completed the course, so the new lesson does not reopen it.
    const { progress: kept, status } = await one('select progress,status from enrollments')
    assert.deepEqual([kept,status],[100,'completed'])
  })
  await t.test('draft courses cannot be purchased; free orders grant enrollment immediately', async () => {
    const start = () => one('select * from start_order($1,array[$2::uuid],null)',[author,course])
    await db.exec("update courses set status='draft',discount_price=0")
    await assert.rejects(start(), /Invalid course/)
    await db.exec("update courses set status='published'")
    assert.equal((await start()).status,'completed')
    assert.equal((await one('select price_paid from enrollments where user_id=$1',[author])).price_paid,'0.00')
  })
  await t.test('password changes invalidate old sessions and reset links', async () => {
    await one("insert into user_sessions(user_id,token_hash) values($1,'old')",[student])
    await one("update profiles set reset_token_hash='old' where id=$1",[student])
    await one("update profiles set password_hash='changed' where id=$1",[student])
    assert.equal((await one('select is_revoked from user_sessions')).is_revoked,true)
    assert.equal((await one('select reset_token_hash from profiles where id=$1',[student])).reset_token_hash,null)
  })
})
