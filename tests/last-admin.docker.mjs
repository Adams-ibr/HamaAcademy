// Two admins demoting, suspending or deleting each other at once, on a real postgres:17.
// Needs Docker, so it is run by hand: node tests/last-admin.docker.mjs
// The container is temporary, has no network, and is always removed.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { EARLIER, LATER } from './database.mjs'

const name = `hama-last-admin-${process.pid}`
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
const psql = ['psql', '-h', '127.0.0.1', '-U', 'postgres', '-qAtX', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose']
const sql = text => docker(['exec', '-i', name, ...psql], text).trim()
const [a, b] = [crypto.randomUUID(), crypto.randomUUID()]

function start(text) {
  const child = spawn('docker', ['exec', '-i', name, ...psql])
  let err = ''
  child.stderr.on('data', data => { err += data })
  child.stdin.end(text)
  return new Promise(resolve => child.on('close', code => resolve({ code, err })))
}
// Both changes are made before either commits. Returns how many admins are left.
async function race(change, begin = 'begin') {
  sql(`insert into profiles(id,name,email,role,email_confirmed)
    values('${a}','A','a@x.co','admin',true),('${b}','B','b@x.co','admin',true)
    on conflict(id) do update set role='admin',is_active=true;`)
  const run = id => start(`${begin}; ${change(id)}; select pg_sleep(1.5); commit;`)
  const results = await Promise.all([run(a), run(b)])
  return { results, left: Number(sql("select count(*) from profiles where role='admin' and is_active")) }
}

try {
  docker(['run', '-d', '--rm', '--network', 'none', '--name', name, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17'])
  // The image restarts once while initialising and accepts TCP only afterwards.
  for (let i = 0; ; i++) {
    try { sql('select 1'); break } catch (error) { if (i > 120) throw error; await sleep(500) }
  }
  sql(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
    create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`)
  for (const file of [...EARLIER, ...LATER]) sql(readFileSync(file, 'utf8'))

  const changes = {
    demote: id => `update profiles set role='student' where id='${id}'`,
    suspend: id => `update profiles set is_active=false where id='${id}'`,
    delete: id => `delete from profiles where id='${id}'`
  }
  sql('alter table profiles disable trigger keep_an_active_admin')
  assert.equal((await race(changes.demote)).left, 0, 'without the trigger both succeed, so this race is real')
  sql('alter table profiles enable trigger keep_an_active_admin')
  for (const [label, change] of Object.entries(changes)) {
    const { results, left } = await race(change)
    assert.equal(left, 1, label)
    assert.equal(results.filter(r => r.code === 0).length, 1, label)
    assert.match(results.find(r => r.code !== 0).err, /PT409/, label)
    console.log(`ok - ${label}: exactly one of two succeeds`)
  }
  const strict = await race(changes.demote, 'begin isolation level repeatable read')
  assert.equal(strict.left, 2, 'repeatable read')
  for (const r of strict.results) assert.match(r.err, /0A000/, 'repeatable read')
  console.log('ok - repeatable read is refused')
} finally {
  try { docker(['rm', '-f', name]) } catch { /* never started */ }
}
