// Demoting an instructor while a course is given to them, on a real postgres:17.
// Needs Docker, so it is run by hand: node tests/course-owner.docker.mjs
// The container is temporary, has no network, and is always removed.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { EARLIER, LATER } from './database.mjs'

const name = `hama-course-owner-${process.pid}`
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
const psql = ['psql', '-h', '127.0.0.1', '-U', 'postgres', '-qAtX', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose']
const sql = text => docker(['exec', '-i', name, ...psql], text).trim()
const [a, b, category] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]

function start(text) {
  const child = spawn('docker', ['exec', '-i', name, ...psql])
  let err = ''
  child.stderr.on('data', data => { err += data })
  child.stdin.end(text)
  return new Promise(resolve => child.on('close', code => resolve({ code, err })))
}
const insert = `insert into courses(title,slug,instructor_id,category_id) values('T',gen_random_uuid(),'${a}','${category}')`
const demote = `update profiles set role='student' where id='${a}'`
const both = async (...steps) => {
  const running = []
  for (const step of steps) { running.push(start(`begin; ${step}; select pg_sleep(1.5); commit;`)); await sleep(400) }
  return Promise.all(running)
}
const reset = () => sql(`delete from courses; update profiles set role='instructor';`)
const broken = () => Number(sql("select count(*) from courses c join profiles p on p.id=c.instructor_id where p.role='student'"))

try {
  docker(['run', '-d', '--rm', '--network', 'none', '--name', name, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17'])
  for (let i = 0; ; i++) {
    try { sql('select 1'); break } catch (error) { if (i > 120) throw error; await sleep(500) }
  }
  sql(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
    create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`)
  for (const file of [...EARLIER, ...LATER]) sql(readFileSync(file, 'utf8'))
  sql(`insert into profiles(id,name,email,role) values('${a}','A','a@x.co','instructor'),('${b}','B','b@x.co','instructor');
    insert into categories(id,name,slug) values('${category}','C','c');`)

  for (const [label, steps, code] of [['demoted first', [demote, insert], /PT422/], ['course first', [insert, demote], /PT409/]]) {
    const [first, second] = await both(...steps)
    assert.deepEqual([first.code, broken()], [0, 0], `${label}: ${first.err}`)
    assert.match(second.err, code, label)
    console.log(`ok - ${label}: the second change is refused`)
    reset()
  }
  for (const result of await both(insert, insert)) assert.equal(result.code, 0, result.err)
  const [x, y] = sql('select id from courses').split('\n')
  sql(`update courses set instructor_id='${b}' where id='${y}'`)
  const give = (id, owner) => `update courses set instructor_id='${owner}' where id='${id}'`
  for (const result of await Promise.all([start(give(x, b)), start(give(y, a))])) assert.equal(result.code, 0, result.err)
  console.log('ok - concurrent assignments do not deadlock')
} finally {
  try { docker(['rm', '-f', name]) } catch { /* never started */ }
}
