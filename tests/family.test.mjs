import test from 'node:test'
import assert from 'node:assert/strict'
import { openDatabase } from './database.mjs'

test('guardian approval and retention', async t => {
  const { one, profile } = await openDatabase(t)
  await assert.rejects(one("select confirm_guardian('parent@example.com','staff',false,true)"))
  const { code } = await one("select confirm_guardian('parent@example.com','staff',true,true) code")
  const child = email => one("insert into profiles(name,email,role,age_group,guardian_proof) values('Nick',$1,'student','child',encode(sha256(convert_to($2,'UTF8')),'hex')) returning id",[email,code])
  await assert.rejects(child('other@example.com'), /Invalid guardian/)
  const { id } = await child('parent@example.com')
  await one('select withdraw_guardian($1)',[id])
  await assert.rejects(one('update profiles set is_active=true where id=$1',[id]), /withdrawn/)
  const stale = await profile()
  await one("update profiles set joined_at=now()-interval '4 months',retention_warned_at=now()-interval '15 days' where id=$1",[stale])
  await one('select run_family_retention()')
  assert.equal(await one('select id from profiles where id=$1',[stale]),undefined)
  assert.ok(await one('select id from profiles where id=$1',[id]))
})
