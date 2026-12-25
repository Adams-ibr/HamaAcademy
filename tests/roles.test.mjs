import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { authorCourseStatus, ipBucket } from '../supabase/functions/auth/rules.ts'

test('only admins publish, and authors cannot move a published course', () => {
  for (const wanted of ['published', 'approved']) {
    assert.equal(authorCourseStatus('admin', wanted), wanted)
    assert.equal(authorCourseStatus('instructor', wanted), 'pending')
    assert.equal(authorCourseStatus('instructor', wanted, 'draft'), 'pending')
  }
  for (const stored of ['published', 'approved']) {
    for (const wanted of ['published', 'approved', 'draft', 'pending', 'archived']) {
      assert.equal(authorCourseStatus('instructor', wanted, stored), undefined)
    }
    assert.equal(authorCourseStatus('admin', 'draft', stored), 'draft')
  }
  assert.equal(authorCourseStatus('instructor', 'draft', 'pending'), 'draft')
})

test('addresses map to one bucket per subscriber; junk maps to none', () => {
  assert.equal(ipBucket(' 203.0.113.7 '), '203.0.113.7')
  assert.equal(ipBucket('::ffff:203.0.113.7'), '203.0.113.7')
  assert.equal(ipBucket('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64')
  assert.equal(ipBucket('2001:0db8:1:2::9'), '2001:db8:1:2::/64')
  for (const junk of ['', 'unknown', 'evil, 1.2.3.4', '1:2', 'a'.repeat(500)]) assert.equal(ipBucket(junk), null)
})

test('roles and accounts migration', async t => {
  const db = new PGlite({ extensions: { pgcrypto } })
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
    create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    alter default privileges grant all on tables to anon, authenticated;
  `)
  await db.exec(await readFile('schema.sql', 'utf8'))
  for (const file of (await readdir('supabase/migrations')).sort()) {
    await db.exec(await readFile(`supabase/migrations/${file}`, 'utf8'))
  }
  await db.exec(await readFile('supabase/migrations/202612250001_roles_and_accounts.sql', 'utf8')) // safe to repeat
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0]
  const { id: author } = await one("insert into profiles(name,email,role) values('A','a@x.co','instructor') returning id")
  const { id: student } = await one("insert into profiles(name,email) values('S','s@x.co') returning id")
  const { id: other } = await one("insert into profiles(name,email) values('O','o@x.co') returning id")
  const { id: category } = await one("insert into categories(name,slug) values('C','c') returning id")
  const { id: course } = await one(`insert into courses(title,slug,instructor_id,category_id,status)
    values('Course','course',$1,$2,'published') returning id`, [author, category])
  await db.exec('set role service_role')

  await t.test('throttle counts within a fixed window and is private', async () => {
    const hit = async () => (await one("select throttle_hit('k',60) as r")).r
    const first = await hit()
    assert.equal(first.hits, 1)
    assert.ok(first.retry_after > 0 && first.retry_after <= 60)
    const { expires_at: end } = await one("select expires_at from auth_throttle where key='k'")
    assert.equal((await hit()).hits, 2)
    assert.deepEqual((await one("select expires_at from auth_throttle where key='k'")).expires_at, end)
    await one("select throttle_undo('k')")
    assert.equal((await hit()).hits, 2)
    await db.exec("update auth_throttle set expires_at=now()-interval '1 second'")
    assert.equal((await hit()).hits, 1)
    assert.deepEqual(await one(`select has_table_privilege('anon','auth_throttle','select') as read,
      has_function_privilege('authenticated','throttle_hit(text,integer)','execute') as run,
      has_function_privilege('anon','throttle_undo(text)','execute') as undo,
      has_function_privilege('anon','record_progress(uuid,uuid,text[],uuid)','execute') as progress`),
    { read: false, run: false, undo: false, progress: false })
  })

  await t.test('enrolled learners continue after unpublishing; new enrolment is refused', async () => {
    const lesson = crypto.randomUUID()
    const exam = crypto.randomUUID()
    await one("select save_curriculum($1,$2,'{}',$3)", [course, author, {
      sections: [{ id: crypto.randomUUID(), title: 'S', lessons: [{ id: lesson, type: 'video', title: 'L', duration: 1 }] }],
      objectives: [], requirements: [], faqs: [],
      assessments: [{ id: exam, title: 'E', passingScore: 50, retakeLimit: 1, timeLimit: 5, questions: [] }]
    }])
    const start = user => one('select * from start_order($1,array[$2::uuid],null)', [user, course])
    await start(student)
    await db.exec("update courses set status='draft'")
    const progress = user => one('select * from record_progress($1,$2,array[$3::text],null)', [user, course, lesson])
    assert.equal((await progress(student)).progress, 100)
    assert.equal((await one("select record_attempt($1,$2,'{}',100) as r", [student, exam])).r.passed, true)
    await assert.rejects(progress(other))
    await assert.rejects(start(other), /Invalid course/)
  })

  await t.test('signed media links are stored in their permanent form', async () => {
    const file = `course-media/${course}/u1/a-file.v1.mp4`
    const host = 'https://abcdefghij.supabase.co/storage/v1/object'
    const signed = `${host}/sign/${file}?token=eyJ.a-b_c.d`
    const stored = `${host}/public/${file}`
    const store = async (content, video = null, resource = null) => {
      await db.query('update lessons set content=$1, video_url=$2, resource_url=$3', [content, video, resource])
      return one('select content, video_url, resource_url from lessons')
    }
    assert.deepEqual(await store(`<video src="${signed}"></video> See ${signed}. Or ${signed}, ok`, signed, `${signed}&download=notes.pdf`), {
      content: `<video src="${stored}"></video> See ${stored}. Or ${stored}, ok`, video_url: stored, resource_url: stored
    })
    assert.equal((await store(`<a href="${signed}&amp;download=">x</a>`)).content, `<a href="${stored}">x</a>`)
    const viewer = link => `https://viewer.example/?url=${link}&embedded=true`
    assert.equal((await store(viewer(signed))).content, viewer(stored))
    for (const foreign of [
      signed.replace('abcdefghij.supabase.co', 'cdn.example.com'),
      signed.replace('.supabase.co', '.supabase.co.evil.example'),
      signed.replace(course, other),
      signed.replace('course-media', 'avatars'),
      'https://cdn.example.com/video.mp4?token=eyJ.a.b&download=x',
      'https://youtu.be/x?token=1.'
    ]) assert.deepEqual(await store(foreign, foreign, foreign), { content: foreign, video_url: foreign, resource_url: foreign })
  })
})
