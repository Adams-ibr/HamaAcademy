// An author's save racing an admin's publish, on a real postgres:17.
// Needs Docker, so it is run by hand: node tests/author-publish.docker.mjs
// The container is temporary, has no network, and is always removed.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { EARLIER, LATER } from './database.mjs'

// 202612250006 adds the rule under test; everything from there on is applied second.
const split = LATER.findIndex(file => file.includes('/202612250006'))

const name = `hama-author-publish-${process.pid}`
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
const psql = ['psql', '-h', '127.0.0.1', '-U', 'postgres', '-qAtX', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose']
const sql = text => docker(['exec', '-i', name, ...psql], text).trim()

// A session kept open, so that statements of two transactions can interleave.
function session(app) {
  const child = spawn('docker', ['exec', '-i', name, ...psql])
  const state = { out: '', err: '' }
  child.stdout.on('data', data => { state.out += data })
  child.stderr.on('data', data => { state.err += data })
  const closed = new Promise(resolve => child.on('close', code => resolve({ code, ...state })))
  child.stdin.write(`set application_name='${app}';\n`)
  return {
    send: text => child.stdin.write(`${text}\n`),
    end: () => { child.stdin.end(); return closed },
    async sees(marker) {
      for (let i = 0; i < 100 && !state.out.includes(marker); i++) await sleep(50)
      assert.ok(state.out.includes(marker), `${app}: no ${marker}. ${state.err}`)
    }
  }
}
async function waitsForLock(app) {
  for (let i = 0; i < 100; i++) {
    if (sql(`select count(*) from pg_stat_activity where application_name='${app}' and wait_event_type='Lock'`) === '1') return
    await sleep(50)
  }
  assert.fail(`${app} never waited for a lock`)
}

const [author, admin, category, course] = Array.from({ length: 4 }, () => crypto.randomUUID())
const body = extra => JSON.stringify({ sections: [], assessments: [], objectives: [], requirements: [], faqs: [], ...extra })
const save = (patch, extra) => `select save_curriculum('${course}','${author}','${JSON.stringify(patch)}','${body(extra)}');`
const publish = `update courses set status='published' where id='${course}';`
const status = () => sql(`select status from courses where id='${course}'`)
const reset = () => sql(`update courses set status='pending',title='Old' where id='${course}'`)
const pending = { title: 'New', status: 'pending', actor_is_admin: false }

// The admin holds the row; the author's save, already decided, waits behind it.
async function publishFirst(extra) {
  reset()
  const a = session('admin'), b = session('author')
  a.send(`begin; ${publish} select 'published-now';`)
  await a.sees('published-now')
  b.send(save(pending, extra))
  await waitsForLock('author')
  a.send('commit;')
  assert.equal((await a.end()).code, 0)
  return b.end()
}

try {
  docker(['run', '-d', '--rm', '--network', 'none', '--name', name, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17'])
  // The image restarts once while initialising and accepts TCP only afterwards.
  for (let i = 0; ; i++) {
    try { sql('select 1'); break } catch (error) { if (i > 120) throw error; await sleep(500) }
  }
  sql(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
    create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    insert into storage.buckets(id, public) values ('course-media', true);`)
  const apply = files => { for (const file of files) sql(readFileSync(file, 'utf8')) }
  apply([...EARLIER, ...LATER.slice(0, split)])
  sql(`insert into profiles(id,name,email,role) values('${author}','A','a@x.co','instructor'),('${admin}','B','b@x.co','admin');
    insert into categories(id,name,slug) values('${category}','C','c');
    insert into courses(id,title,slug,instructor_id,category_id) values('${course}','Old','c','${author}','${category}');`)

  assert.equal((await publishFirst()).code, 0)
  assert.equal(status(), 'pending', 'without 202612250006 the publish is lost, so this race is real')
  console.log('ok - reproduced before 202612250006')

  apply(LATER.slice(split))
  apply([...EARLIER, ...LATER].filter(file => file.includes('/20261225'))) // again, on real Postgres
  assert.equal((await publishFirst()).code, 0)
  assert.equal(sql(`select status,title from courses where id='${course}'`), 'published|New', 'published, and the edit is kept')
  console.log('ok - publish first, then a waiting save')

  reset()
  const revision = Number(sql(`select content_revision from courses where id='${course}'`)) + 1 // reset below adds one
  const stale = await publishFirst({ revision })
  assert.match(stale.err, /PT409/)
  assert.equal(sql(`select status,title from courses where id='${course}'`), 'published|Old')
  console.log('ok - with a revision the waiting save is refused')

  reset()
  const a = session('author'), b = session('admin')
  a.send(`begin; ${save(pending)} select 'saved-now';`)
  await a.sees('saved-now')
  b.send(publish)
  await waitsForLock('admin')
  a.send('commit;')
  assert.deepEqual([(await a.end()).code, (await b.end()).code, status()], [0, 0, 'published'])
  console.log('ok - save first, then a waiting publish')
} finally {
  try { docker(['rm', '-f', name]) } catch { /* never started */ }
}
