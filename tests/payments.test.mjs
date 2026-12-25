import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EARLIER, LATER, openDatabase } from './database.mjs'
import { alreadyRefunded, paymentOutcome, netTotal, resolvePending, revenueTotals, unknownTransaction } from '../supabase/functions/auth/payment-rules.ts'

test('a payment still processing is neither declined nor accepted', () => {
  for (const status of ['ongoing', 'pending', 'processing', 'queued', 'something-new', undefined]) {
    assert.equal(paymentOutcome(status), 'pending')
  }
  for (const status of ['success', 'abandoned', 'failed', 'reversed']) assert.equal(paymentOutcome(status), status)
})

test('only a complete earlier refund counts as already refunded', () => {
  assert.ok(alreadyRefunded('Transaction has been fully reversed'))
  assert.ok(alreadyRefunded('Transaction has already been refunded.'))
  for (const message of ['Transaction has been partially reversed', 'Refund amount cannot be more than transaction amount',
    'Transaction has not been reversed', 'Transaction not found', undefined]) assert.ok(!alreadyRefunded(message))
})

test('a pending order is given up only when Paystack says nothing is being paid', () => {
  const recent = { resumable: true, expired: false, preparing: false }
  const old = { ...recent, expired: true }, otherCart = { ...recent, resumable: false }
  const preparing = { ...otherCart, preparing: true }
  for (const order of [recent, old, otherCart, preparing]) {
    assert.equal(resolvePending('success', order), 'fulfill')
    assert.equal(resolvePending('unreachable', order), 'refuse')
  }
  for (const [answer, ...expected] of [
    ['pending', 'resume', 'resume', 'refuse', 'refuse'],
    ['abandoned', 'resume', 'supersede', 'supersede', 'refuse'],
    ['failed', 'supersede', 'supersede', 'supersede', 'refuse'],
    ['unknown', 'supersede', 'supersede', 'supersede', 'refuse']
  ]) assert.deepEqual([recent, old, otherCart, preparing].map(order => resolvePending(answer, order)), expected, answer)
  assert.ok(unknownTransaction({ message: 'Transaction reference not found' }))
  assert.ok(unknownTransaction({ code: 'transaction_not_found' }))
  for (const data of [null, {}, { message: 'Invalid key' }, { message: 'Internal error' }]) assert.ok(!unknownTransaction(data))
})

test('net revenue subtracts refunds once', () => {
  assert.deepEqual(revenueTotals([{ total: '100.00', status: 'completed' }, { total: 40, status: 'refunded' },
    { total: 5, status: 'pending' }, { total: 5, status: 'failed' }]),
  { gross: 140, net: 100, refunds: 40, completed: 1, refunded: 1 })
})

test('partial refunds of completed orders are subtracted from net revenue', () => {
  const order = (total, status, ...kobo) => ({ total, status, refunds_processed: Object.fromEntries(kobo.map((k, i) => [i, k])) })
  assert.deepEqual(revenueTotals([order('100.00', 'completed', 1010, 2020), order(0.3, 'completed', 10), order(50, 'refunded', 2000), order(9, 'pending', 100)]),
    { gross: 150.3, net: 69.9, refunds: 80.4, completed: 2, refunded: 1 })
  // Completed although refunds reached the total: an admin recorded that the money was not returned.
  assert.equal(netTotal(order(100, 'completed', 10000)), 100)
  assert.equal(netTotal({ total: 5, status: 'completed' }), 5)
})

test('orders, fulfillment and refunds', async t => {
  const { db, all, one, profile, course } = await openDatabase(t)
  await db.exec('set role service_role')
  let count = 0
  const start = async (user, courses, page = true) => {
    const order = await one('select * from start_order($1,$2,$3)', [user, courses, `ref-${++count}`])
    if (page) await one("update orders set authorization_url='https://pay' where id=$1", [order.id])
    return order
  }
  const fulfill = o => one('select fulfill_order($1,$2,$3)', [o.id, o.payment_reference, Math.round(o.total * 100)])
  const refund = o => one('select refund_order($1)', [o.id])
  const load = o => one('select * from orders where id=$1', [o.id])
  const owned = async user => (await all('select course_id from enrollments where user_id=$1', [user])).map(r => r.course_id).sort()
  const supersede = o => one("update orders set status='failed' where id=$1", [o.id])
  // Two paid orders for one course: the first was superseded but paid from an open tab.
  const payTwice = async (user, first, second) => {
    const a = await start(user, first)
    await supersede(a)
    const b = await start(user, second)
    await fulfill(b)
    await fulfill(a)
    return [a, b]
  }

  await t.test('only the server can settle or refund', async () => {
    for (const fn of ['refund_order(uuid)', 'fulfill_order(uuid,text,bigint)', 'start_order(uuid,uuid[],text)']) {
      for (const [role, allowed] of [['anon', false], ['authenticated', false], ['service_role', true]]) {
        assert.equal((await one('select has_function_privilege($1,$2,$3) as ok', [role, fn, 'execute'])).ok, allowed, `${role} ${fn}`)
      }
    }
  })

  await t.test('refund removes only what the order granted, including its free items', async () => {
    const user = await profile(), [paid, free, kept] = [await course(), await course(0), await course()]
    await fulfill(await start(user, [kept]))
    const order = await start(user, [paid, free])
    await fulfill(order)
    await fulfill(order)
    assert.deepEqual(await owned(user), [paid, free, kept].sort())
    assert.equal((await one('select count(distinct order_id)::int as n from enrollments where user_id=$1', [user])).n, 2)
    await refund(order)
    await refund(order)
    assert.deepEqual(await owned(user), [kept])
    assert.equal((await load(order)).status, 'refunded')
    await assert.rejects(fulfill(order), /not pending/)
    assert.deepEqual(await owned(user), [kept])
  })

  await t.test('a course enrolled for free earlier survives the refund of a later order', async () => {
    const user = await profile(), [free, paid] = [await course(0), await course()]
    await one('select start_order($1,$2,null)', [user, [free]])
    const order = await start(user, [paid])
    await fulfill(order)
    await refund(order)
    assert.deepEqual(await owned(user), [free])
  })

  await t.test('a second charge is flagged and either order can be refunded without losing access', async () => {
    for (const refundFirst of [true, false]) {
      const user = await profile(), shared = await course(), other = await course()
      const [late, owner] = await payTwice(user, [shared, other], [shared])
      assert.deepEqual((await load(late)).duplicate_course_ids, [shared])
      assert.deepEqual((await load(owner)).duplicate_course_ids, [])
      assert.deepEqual(await owned(user), [shared, other].sort())
      await refund(refundFirst ? owner : late)
      assert.deepEqual(await owned(user), refundFirst ? [shared, other].sort() : [shared])
      const survivor = refundFirst ? late : owner
      assert.deepEqual((await load(survivor)).duplicate_course_ids, [])
      await refund(survivor)
      assert.deepEqual(await owned(user), [])
    }
  })

  await t.test('a pending order of any age blocks a new one until the provider is asked', async () => {
    const user = await profile(), [a, b] = [await course(), await course()]
    const blocked = async (courses, resumable, expired = false) => assert.rejects(start(user, courses), error => {
      assert.equal(error.code, 'PT409')
      assert.deepEqual(JSON.parse(error.detail), { orderId: order.id, resumable, expired })
      return true
    })
    const order = await start(user, [a, b])
    await blocked([b, a], true)
    await blocked([a], false)
    await one('update courses set price=90 where id=$1', [a])
    await blocked([a, b], false)
    assert.equal((await start(await profile(), [a])).status, 'pending')
    // Old, and without a saved page: it may still have been paid.
    await one("update orders set created_at=now()-interval '31 days',authorization_url=null where id=$1", [order.id])
    await blocked([a], false, true)
    assert.equal((await load(order)).status, 'pending')
    // Once given up, money that still arrives for it is honoured.
    await supersede(order)
    const next = await start(user, [a])
    await fulfill(order)
    assert.deepEqual(await owned(user), [a, b].sort())
    await fulfill(next)
    assert.deepEqual((await load(next)).duplicate_course_ids, [a])
  })

  await t.test('refund refuses unpaid orders; accounts with orders can still be deleted', async () => {
    const user = await profile(), order = await start(user, [await course()])
    await assert.rejects(refund(order), /not completed/)
    await fulfill(order)
    await one('delete from profiles where id=$1', [user])
    assert.deepEqual(await owned(user), [])
  })
})

test('migrating a database with data, twice', async t => {
  const { all, one, apply, profile, course } = await openDatabase(t, EARLIER)
  const buy = async (user, courses) => {
    const ref = crypto.randomUUID()
    const order = await one('select * from start_order($1,$2,$3)', [user, courses, ref])
    return { ...order, settle: () => one('select fulfill_order($1,$2,$3)', [order.id, ref, order.total * 100]) }
  }
  const [a, b] = [await course(), await course()], user = await profile(), refunded = await profile()
  const first = await buy(user, [a]), second = await buy(user, [a, b]), old = await buy(refunded, [a])
  await one("update orders set created_at=now()-interval '1 hour' where id=$1", [first.id])
  for (const order of [first, second, old]) await order.settle()
  await one("update orders set status='refunded' where id=$1", [old.id])
  for (const q of ['Second?', 'First?']) await one("insert into course_faqs(course_id,question,answer) values($1,$2,'')", [a, q])
  const snapshot = () => Promise.all([
    all('select id,status,duplicate_course_ids from orders order by id'),
    all('select id,order_id from enrollments order by id'),
    all('select id,question,position from course_faqs order by position'),
    all('select id,student_count from courses order by id'),
    all('select * from storage.buckets order by id')
  ])
  await apply(LATER)
  const once = await snapshot()
  await one("update course_faqs set position=1-position")
  const moved = await snapshot()
  await apply(LATER)
  assert.deepEqual(await snapshot(), moved)

  assert.deepEqual(once[2].map(f => [f.question, f.position]), [['Second?', 0], ['First?', 1]])
  const enrollment = (u, c) => one('select order_id from enrollments where user_id=$1 and course_id=$2', [u, c])
  assert.equal((await enrollment(user, a)).order_id, first.id)
  assert.equal((await enrollment(user, b)).order_id, second.id)
  assert.equal((await enrollment(refunded, a)).order_id, null) // Not back-filled: review by hand.
  assert.deepEqual((await one('select duplicate_course_ids as ids from orders where id=$1', [second.id])).ids, [a])
  assert.equal((await one('select student_count as n from courses where id=$1', [a])).n, 2)
  assert.equal((await one("select public from storage.buckets where id='avatars'")).public, true)
})
