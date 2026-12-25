import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EARLIER, LATER, openDatabase } from './database.mjs'
import { disputeEvent, instructorPayouts, lastMonths, needsAttention, refundEvent, refundOverdue, unreadableEvent } from '../supabase/functions/auth/payment-rules.ts'

test('refund and dispute events are read as Paystack documents them', () => {
  const data = { status: 'processed', transaction_reference: 'T1', refund_reference: '132', amount: '5000', currency: 'NGN' }
  assert.deepEqual(refundEvent({ event: 'refund.processed', data }), { p_reference: 'T1', p_status: 'processed', p_kobo: 5000, p_refund_reference: '132' })
  assert.deepEqual(refundEvent({ event: 'refund.pending', data: { ...data, amount: 5000, refund_reference: null } }),
    { p_reference: 'T1', p_status: 'pending', p_kobo: 5000, p_refund_reference: null })
  for (const change of [{ amount: undefined }, { amount: '' }, { amount: 'x' }, { amount: 1.5 }, { amount: -1 }, { currency: 'USD' }]) {
    assert.equal(refundEvent({ event: 'refund.processed', data: { ...data, ...change } }).p_kobo, null, JSON.stringify(change))
  }
  for (const payload of [{}, { event: 'charge.success', data }, { event: 'refund.other', data }, { event: 'refund.failed' }, { event: 'refund.failed', data: {} }]) {
    assert.equal(refundEvent(payload), null)
  }
  const nested = { ...data, transaction_reference: undefined, transaction: { reference: 'T2' } }
  assert.equal(refundEvent({ event: 'refund.failed', data: nested }).p_reference, 'T2')
  assert.deepEqual(unreadableEvent({ event: 'refund.failed', data: { status: 'failed', customer: { email: 'private' } } }),
    { event: 'webhook_unreadable', name: 'refund.failed', keys: ['status', 'customer'] })
  assert.deepEqual(unreadableEvent({ event: 'charge.dispute.create' }).keys, [])
  for (const event of ['charge.success', 'transfer.success', undefined]) assert.equal(unreadableEvent({ event, data }), null)
  const dispute = { id: 7, resolution: 'auto-accepted', transaction: { reference: 'T1' }, transaction_reference: null }
  assert.deepEqual(disputeEvent({ event: 'charge.dispute.resolve', data: dispute }),
    { p_reference: 'T1', p_dispute: '7', p_resolved: true, p_resolution: 'auto-accepted' })
  assert.equal(disputeEvent({ event: 'charge.success', data: dispute }), null)
  assert.equal(disputeEvent({ event: 'charge.dispute.create', data: { id: 7 } }), null)
})

test('orders that need an admin', () => {
  const now = Date.parse('2026-12-25'), days = n => new Date(now - n * 86_400_000).toISOString()
  const order = { status: 'completed' }, attention = change => needsAttention({ ...order, ...change }, now)
  assert.ok(!attention({}))
  for (const [refund_status, expected] of [['pending', false], ['processed', false], ['failed', true], ['partial', true], ['needs_attention', true]]) {
    assert.equal(attention({ refund_status, refund_status_at: days(1) }), expected, refund_status)
    assert.equal(attention({ refund_status, refund_status_at: days(1), attention_resolved_at: days(0) }), false, `${refund_status}, seen`)
  }
  for (const [age, expected] of [[13.9, false], [14.1, true]]) {
    const pending = { status: 'refunded', refund_status: 'pending', refund_status_at: days(age) }
    assert.deepEqual([refundOverdue(pending, now), attention(pending)], [expected, expected], `${age} days`)
  }
  assert.ok(attention({ refund_status: 'processed', refund_alert: 'failed_after_processed' }))
  const disputes = (...list) => ({ disputes: Object.fromEntries(list.map(([status, resolution], i) => [i, { status, resolution }])) })
  assert.ok(attention(disputes(['open', null])))
  assert.ok(attention(disputes(['resolved', 'declined'], ['open', null])))
  assert.ok(attention(disputes(['resolved', 'merchant-accepted'])))
  assert.ok(!attention(disputes(['resolved', 'declined'])))
  assert.ok(!attention({ status: 'refunded', ...disputes(['resolved', 'merchant-accepted']) }))
})

test('the revenue window does not shift at the end of a month', () => {
  const months = now => lastMonths(now, 6).map(d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`)
  const expected = ['2026-2-1', '2026-3-1', '2026-4-1', '2026-5-1', '2026-6-1', '2026-7-1']
  assert.deepEqual(months(new Date(2026, 6, 31, 23)), expected)
  assert.deepEqual(months(new Date(2026, 6, 1)), expected)
  assert.equal(months(new Date(2026, 0, 31))[0], '2025-8-1')
})

test('instructor payouts use the share stored with each sale', () => {
  const order = (status, ...items) => ({ status, order_items: items.map(([price, share_percent]) => ({ price, share_percent })) })
  assert.equal(instructorPayouts([order('completed', [100, 70], ['50.00', 40]), order('refunded', [100, 70]), order('pending', [9, 70])]), 90)
  assert.equal(instructorPayouts([order('completed', [1.15, 50])]), 0.58)
  assert.equal(instructorPayouts([order('completed', [0, 70], [10, null])]), 0)
})

test('refund events', async t => {
  const { db, all, one, profile, course, author } = await openDatabase(t)
  await db.exec('set role service_role')
  let count = 0
  const start = async (user, courses) => one('select * from start_order($1,$2,$3)', [user, courses, `ref-${++count}`])
  const fulfill = o => one('select fulfill_order($1,$2,$3)', [o.id, o.payment_reference, Math.round(o.total * 100)])
  const load = o => one('select * from orders where id=$1', [o.id])
  const state = async o => { const { status, refund_status } = await load(o); return [status, refund_status] }
  const request = async (o, failures = 0) => (await one('select request_refund($1,$2,$3) as r', [o.id, failures, 'id-1'])).r
  const resolve = async (o, outcome, note = 'checked', expected = null, override = false) =>
    (await one('select settle_refund($1,$2,$3,$4,$5,$6) as r', [o.id, author, outcome, note, expected, override])).r
  const age = o => one("update orders set refund_status_at=now()-interval '2 hours' where id=$1", [o.id])
  const event = async (o, status, reference = null, kobo = o.total * 100) =>
    (await one('select apply_refund_event($1,$2,$3,$4) as r', [o.payment_reference, status, kobo, reference])).r?.outcome
  const dispute = async (o, id, resolved, resolution = null) =>
    (await one('select apply_dispute_event($1,$2,$3,$4) as r', [o.payment_reference, id, resolved, resolution])).r?.outcome
  const enrollments = user => all('select * from enrollments where user_id=$1 order by course_id', [user])
  const owned = async user => (await enrollments(user)).map(e => e.course_id)
  const archived = async user => (await one('select count(*)::int as n from revoked_enrollments where user_id=$1', [user])).n
  const curriculum = async (id, lessons) => one("select save_curriculum($1,$2,'{}',$3)", [id, author, {
    objectives: [], requirements: [], faqs: [], assessments: [],
    sections: [{ id, title: 'S', lessons: lessons.map(l => ({ id: l, title: 'L', type: 'video', duration: 1 })) }]
  }])
  const progress = (user, id, done, current = null) => one('select * from record_progress($1,$2,$3,$4)', [user, id, done, current])
  const bought = async (...courses) => {
    const user = await profile(), order = await start(user, courses)
    await fulfill(order)
    return [user, order]
  }
  const uuids = n => Array.from({ length: n }, () => crypto.randomUUID())

  await t.test('only the server can call the refund functions or see archived enrollments', async () => {
    for (const fn of ['refund_order(uuid)', 'request_refund(uuid,integer,text)', 'resolve_refund(uuid,uuid,text,text)', 'settle_refund(uuid,uuid,text,text,text,boolean)', 'restore_refunded_order(uuid)',
      'apply_refund_event(text,text,bigint,text)', 'apply_dispute_event(text,text,boolean,text)']) {
      for (const [role, allowed] of [['anon', false], ['authenticated', false], ['service_role', true]]) {
        assert.equal((await one('select has_function_privilege($1,$2,$3) as ok', [role, fn, 'execute'])).ok, allowed, `${role} ${fn}`)
      }
      const { config, definer } = await one('select proconfig::text as config, prosecdef as definer from pg_proc where oid=$1::regprocedure', [fn])
      assert.match(config, /search_path=public, pg_temp/, fn)
      assert.equal(definer, false, fn)
    }
    for (const role of ['anon', 'authenticated']) {
      assert.equal((await one("select has_table_privilege($1,'revoked_enrollments','select,insert,update,delete') as ok", [role])).ok, false, role)
    }
    assert.equal((await one("select relrowsecurity as on from pg_class where oid='revoked_enrollments'::regclass")).on, true)
  })

  await t.test('a failed refund gives back access, progress and certificate', async () => {
    const [half, done] = [await course(), await course()], [a, b] = uuids(2), [c] = uuids(1)
    await one('update courses set has_certificate=true where id=$1', [done])
    await curriculum(half, [a, b])
    await curriculum(done, [c])
    const [user, order] = await bought(half, done)
    await progress(user, half, [a], b)
    await progress(user, done, [c])
    const before = await enrollments(user), certificates = await all('select * from certificates where user_id=$1', [user])
    assert.equal(certificates.length, 1)

    assert.equal(await request(order), 'pending')
    assert.deepEqual([await state(order), await owned(user)], [['refunded', 'pending'], []])
    assert.ok((await load(order)).refund_requested_at)
    await assert.rejects(progress(user, half, [a]), /no rows/)
    for (const status of ['pending', 'processing', 'pending']) assert.equal(await event(order, status), 'ignored')
    assert.deepEqual(await owned(user), [])

    assert.equal(await event(order, 'failed', 'F1'), 'restored')
    assert.deepEqual(await enrollments(user), before)
    assert.deepEqual(await all('select * from certificates where user_id=$1', [user]), certificates)
    assert.equal(await archived(user), 0)
    const failed = await load(order)
    assert.deepEqual([failed.status, failed.refund_status, failed.refund_reference, !!failed.refund_failed_reason], ['completed', 'failed', 'F1', true])
    for (const status of ['failed', 'pending', 'processing', 'needs-attention']) assert.equal(await event(order, status, 'F1'), 'ignored', status)
    assert.deepEqual([await state(order), await enrollments(user)], [['completed', 'failed'], before])

    // A second refund: the first failure, delivered again, must not undo it.
    assert.equal(await request(order, 1), 'pending')
    assert.equal(await event(order, 'failed', 'F1'), 'ignored')
    assert.deepEqual([await state(order), await owned(user)], [['refunded', 'pending'], []])
    assert.equal((await load(order)).refund_failed_reason, null)
    assert.equal(await event(order, 'processed', 'P1'), 'processed')
    for (const [status, reference] of [['processed', 'P1'], ['failed', 'F1'], ['pending', null], ['needs-attention', 'N']]) {
      assert.equal(await event(order, status, reference), 'ignored', `${status} after processed`)
    }
    assert.deepEqual([await state(order), await owned(user)], [['refunded', 'processed'], []])
    await assert.rejects(one('select restore_refunded_order($1)', [order.id]), /has been refunded/)
    await assert.rejects(fulfill(order), /not pending/)
  })

  await t.test('events that overtake the reply to the refund request', async () => {
    const [user, order] = await bought(await course())
    assert.equal(await event(order, 'failed'), 'failed')
    assert.equal(await request(order, 0), 'failed')
    assert.deepEqual([await state(order), (await owned(user)).length], [['completed', 'failed'], 1])
    const [other, settled] = await bought(await course())
    assert.equal(await event(settled, 'processed', 'P'), 'revoked')
    assert.equal(await request(settled, 0), 'processed')
    assert.deepEqual([await state(settled), await owned(other)], [['refunded', 'processed'], []])
  })

  await t.test('a second request neither settles nor restarts the refund', async () => {
    const [user, order] = await bought(await course())
    await request(order)
    const first = await load(order)
    assert.equal(await request(order), 'pending')
    assert.deepEqual(await load(order), first)
    assert.equal(await event(order, 'failed', 'F'), 'restored')
    assert.equal((await owned(user)).length, 1)
  })

  await t.test('a failure reported after the refund settled is flagged, and an admin can give access back only then, with an override', async () => {
    for (const reference of ['F', null, 'P']) {
      const [user, order] = await bought(await course())
      await event(order, 'processed', 'P')
      assert.equal(await event(order, 'failed', reference), 'failed_after_processed')
      const row = await load(order)
      assert.deepEqual([row.status, row.refund_status, row.refund_alert, needsAttention(row)], ['refunded', 'processed', 'failed_after_processed', true])
      await assert.rejects(resolve(order, 'failed', 'x', 'processed'), { code: 'PT409', detail: 'REFUND_SETTLED' })
      assert.equal(await resolve(order, 'dismissed'), 'processed')
      assert.deepEqual([await state(order), await owned(user), needsAttention(await load(order))], [['refunded', 'processed'], [], false])
      await assert.rejects(resolve(order, 'failed', 'x', 'processed', true), { detail: 'REFUND_SETTLED' }, 'no longer flagged')
    }
    const [buyer, returned] = await bought(await course())
    await event(returned, 'processed', 'P')
    await assert.rejects(resolve(returned, 'failed', 'x', 'processed', true), { detail: 'REFUND_SETTLED' }, 'no failure reported')
    await event(returned, 'failed', 'F')
    await assert.rejects(resolve(returned, 'failed', ' ', 'processed', true), /required/)
    assert.equal(await resolve(returned, 'failed', 'x', 'processed', true), 'failed')
    assert.deepEqual([await state(returned), (await owned(buyer)).length, needsAttention(await load(returned))], [['completed', 'failed'], 1, false])
    // Settled by an admin only: a later failure is new evidence.
    const [user, order] = await bought(await course())
    await request(order)
    await resolve(order, 'processed')
    assert.equal(await event(order, 'failed', 'F'), 'failed_after_processed')
    assert.equal(await resolve(order, 'failed', 'x', 'processed'), 'failed')
    assert.deepEqual([await state(order), (await owned(user)).length, needsAttention(await load(order))], [['completed', 'failed'], 1, false])
  })

  await t.test('a decision applies only to the state the admin saw', async () => {
    const [user, order] = await bought(await course())
    await request(order)
    await event(order, 'processed', 'P')
    const before = await load(order)
    await assert.rejects(resolve(order, 'failed', 'x', 'pending'), { code: 'PT409', detail: 'REFUND_STATE_CHANGED' })
    assert.deepEqual([await load(order), await owned(user)], [before, []])

    const [, twice] = await bought(await course())
    await request(twice)
    assert.equal(await resolve(twice, 'failed', 'x', 'pending'), 'failed')
    await assert.rejects(resolve(twice, 'processed', 'x', 'pending'), { detail: 'REFUND_STATE_CHANGED' })
    await assert.rejects(resolve(twice, 'processed', 'x', 'failed'), { detail: 'REFUND_ALREADY_RESOLVED' })
    assert.equal(await resolve(twice, 'processed', 'x', 'failed', true), 'processed')
    await resolve(twice, 'dismissed', 'x', 'processed') // Does not hide the earlier decision.
    await assert.rejects(resolve(twice, 'failed', 'x', 'processed'), { detail: 'REFUND_ALREADY_RESOLVED' })
    // A new refund is not covered by the decision about the last one.
    assert.equal(await resolve(twice, 'failed', 'x', 'processed', true), 'failed')
    await request(twice, (await load(twice)).refund_failures)
    assert.equal(await resolve(twice, 'processed', 'x', 'pending'), 'processed')

    const [, disputed] = await bought(await course())
    await dispute(disputed, '1', false)
    await assert.rejects(resolve(disputed, 'dismissed', 'x', 'pending'), { detail: 'REFUND_STATE_CHANGED' })
    assert.equal(await resolve(disputed, 'dismissed', 'x', 'none'), null)
  })

  await t.test('a repeated failure without a reference does not undo a later refund', async () => {
    const [user, order] = await bought(await course())
    await request(order)
    assert.equal(await event(order, 'failed', null), 'restored')
    await request(order, 1)
    assert.equal(await event(order, 'failed', null), 'failed_unidentified')
    assert.deepEqual([await state(order), await owned(user), needsAttention(await load(order))], [['refunded', 'pending'], [], true])
    assert.equal(await event(order, 'processed', 'P'), 'processed')
    assert.equal(needsAttention(await load(order)), false)
  })

  await t.test('a settled purchase is not revived by a later refund that fails', async () => {
    const id = await course(), [a, b] = uuids(2)
    await curriculum(id, [a, b])
    const [user, first] = await bought(id)
    await progress(user, id, [a, b])
    await request(first)
    await event(first, 'processed', 'P')
    const second = await start(user, [id])
    await fulfill(second)
    await progress(user, id, [a])
    await request(second)
    await event(second, 'failed', 'F')
    assert.deepEqual((await enrollments(user)).map(e => [e.progress, e.status, e.completed_lessons]), [[50, 'active', [a]]])
  })

  await t.test('an admin settles a refund by hand, with a note', async () => {
    const [user, order] = await bought(await course())
    await assert.rejects(resolve(order, 'failed'), { code: 'PT409' })
    await request(order)
    for (const [outcome, note] of [['processed', ' '], ['processed', null], ['other', 'x'], [null, 'x']]) await assert.rejects(resolve(order, outcome, note), /required/)
    await assert.rejects(resolve(order, 'dismissed'), { code: 'PT409' })
    assert.equal(await resolve(order, 'failed', 'bank rejected it'), 'failed')
    assert.deepEqual([await state(order), (await owned(user)).length], [['completed', 'failed'], 1])
    assert.equal(await resolve(order, 'processed', 'paid by transfer', 'failed', true), 'processed')
    assert.deepEqual([await state(order), await owned(user)], [['refunded', 'processed'], []])
    const { refund_notes } = await load(order)
    assert.deepEqual(refund_notes.map(({ by, outcome, note }) => [by, outcome, note]), [[author, 'failed', 'bank rejected it'], [author, 'processed', 'paid by transfer']])

    const [, partial] = await bought(await course())
    await event(partial, 'processed', 'P', 1000)
    assert.equal(await resolve(partial, 'dismissed'), 'partial')
    assert.equal(needsAttention(await load(partial)), false)
    await dispute(partial, '1', false)
    assert.equal(needsAttention(await load(partial)), true)
    await resolve(partial, 'dismissed')
    assert.deepEqual([needsAttention(await load(partial)), (await state(partial))[0]], [false, 'completed'])
  })

  await t.test('another dashboard refund after a failed one is noticed', async () => {
    const [, order] = await bought(await course())
    await event(order, 'failed', 'F')
    assert.equal(await event(order, 'pending'), 'ignored') // Late event of the failed one.
    assert.equal(await event(order, 'needs-attention', 'F'), 'ignored')
    assert.equal((await load(order)).refund_restored, false)
    await age(order)
    assert.equal(await event(order, 'pending'), 'pending')
    assert.equal(await event(order, 'needs-attention', 'N'), 'needs_attention')
  })

  await t.test('merged progress that completes the course earns its certificate', async () => {
    const id = await course(), [a, b] = uuids(2)
    await one('update courses set has_certificate=true where id=$1', [id])
    await curriculum(id, [a, b])
    const [user, order] = await bought(id)
    await progress(user, id, [a])
    await request(order)
    await fulfill(await start(user, [id]))
    await progress(user, id, [b])
    await event(order, 'failed', 'F')
    const [row] = await enrollments(user), [certificate] = await all('select id from certificates where user_id=$1', [user])
    assert.deepEqual([row.status, row.progress, row.certificate_issued, row.certificate_id], ['completed', 100, true, certificate?.id])
  })

  await t.test('a processed refund after a failed one still ends access', async () => {
    const [user, order] = await bought(await course())
    await request(order)
    await event(order, 'failed', 'F')
    assert.equal(await event(order, 'processed', 'P'), 'revoked')
    assert.deepEqual([await state(order), await owned(user)], [['refunded', 'processed'], []])
  })

  await t.test('a refund made in the dashboard ends access only once processed in full', async () => {
    const [user, order] = await bought(await course(), await course(0))
    assert.equal(await event(order, 'pending'), 'pending')
    assert.equal(await event(order, 'needs-attention', 'N'), 'needs_attention')
    assert.equal(await event(order, 'processing'), 'ignored')
    assert.deepEqual([await state(order), (await owned(user)).length], [['completed', 'needs_attention'], 2])
    assert.equal(await event(order, 'processed', 'P'), 'revoked')
    assert.deepEqual([await state(order), await owned(user)], [['refunded', 'processed'], []])
    assert.equal((await load(order)).refund_requested_at, null)
  })

  await t.test('partial refunds are flagged; together they can amount to a full one', async () => {
    const [user, order] = await bought(await course())
    assert.equal(await event(order, 'processed', 'P1', 4000), 'partial')
    assert.equal(await event(order, 'processed', 'P1', 4000), 'ignored')
    assert.equal(await event(order, 'processed', null, 3000), 'partial')
    assert.equal(await event(order, 'processed', null, 3000), 'ignored')
    assert.equal(await event(order, 'processed', 'P2', null), 'partial')
    assert.deepEqual([await state(order), (await owned(user)).length], [['completed', 'partial'], 1])
    assert.equal(await event(order, 'processed', 'P3', 3000), 'revoked')
    assert.deepEqual([await state(order), await owned(user)], [['refunded', 'processed'], []])
  })

  await t.test('a smaller refund does not settle the full one', async () => {
    const [user, order] = await bought(await course())
    await request(order)
    assert.equal(await event(order, 'failed', 'small', 1000), 'partial_failed')
    assert.equal(await event(order, 'processed', 'P', 1000), 'partial')
    assert.deepEqual([await state(order), await owned(user)], [['refunded', 'pending'], []])
    assert.equal(await event(order, 'failed', 'rest', 9000), 'restored')
    assert.equal((await owned(user)).length, 1)
  })

  await t.test('restoring follows course edits made during the refund', async () => {
    const id = await course(), [a, b, c] = uuids(3)
    await curriculum(id, [a, b])
    const [user, order] = await bought(id)
    await progress(user, id, [a, b], b)
    const [other, second] = await bought(id)
    await progress(other, id, [b], b)
    await request(order)
    await request(second)
    await curriculum(id, [a, c])
    await event(order, 'failed', 'F')
    await event(second, 'failed', 'F')
    const [finished] = await enrollments(user), [active] = await enrollments(other)
    assert.deepEqual([finished.completed_lessons, finished.progress, finished.status, finished.current_lesson_id], [[a], 100, 'completed', null])
    assert.deepEqual([active.completed_lessons, active.progress, active.status, active.current_lesson_id], [[], 0, 'active', null])
  })

  await t.test('bought again during the refund: progress is merged and the double payment flagged', async () => {
    const id = await course(), [a, b] = uuids(2)
    await curriculum(id, [a, b, ...uuids(2)])
    const [user, order] = await bought(id)
    await progress(user, id, [a], a)
    await request(order)
    const again = await start(user, [id])
    await fulfill(again)
    await progress(user, id, [b], b)
    await event(order, 'failed', 'F')
    const [row, ...none] = await enrollments(user)
    assert.deepEqual([none.length, row.order_id, row.progress, row.completed_lessons.sort(), row.current_lesson_id], [0, again.id, 50, [a, b].sort(), b])
    assert.deepEqual([(await load(order)).duplicate_course_ids, (await load(again)).duplicate_course_ids], [[id], []])
  })

  await t.test('progress follows the learner when both orders for a course are refunded', async () => {
    const id = await course(), [a, b] = uuids(2)
    await curriculum(id, [a, b])
    const user = await profile(), first = await start(user, [id])
    await one("update orders set status='failed' where id=$1", [first.id])
    const second = await start(user, [id])
    await fulfill(second)
    await fulfill(first)
    await progress(user, id, [a])
    await request(second)
    await request(first)
    assert.deepEqual(await owned(user), [])
    await event(second, 'failed', 'F')
    assert.deepEqual((await enrollments(user)).map(e => [e.order_id, e.progress]), [[second.id, 50]])
    await event(first, 'failed', 'F')
    assert.deepEqual((await enrollments(user)).map(e => [e.order_id, e.progress]), [[second.id, 50]])
    assert.deepEqual([(await load(first)).duplicate_course_ids, (await load(second)).duplicate_course_ids], [[id], []])
  })

  await t.test('a payment refunded before it was confirmed never grants access', async () => {
    const user = await profile(), order = await start(user, [await course()])
    assert.equal(await event(order, 'processed', 'P'), 'processed')
    await assert.rejects(fulfill(order), /not pending/)
    assert.deepEqual([await state(order), await owned(user)], [['refunded', 'processed'], []])
    assert.equal((await one("select apply_refund_event('unknown','processed',1,null) as r")).r, null)
  })

  await t.test('disputes are recorded without changing access', async () => {
    const [user, order] = await bought(await course())
    assert.equal(await dispute(order, '1', false), 'open')
    assert.equal(await dispute(order, '1', false), 'ignored')
    assert.equal(await dispute(order, '1', true, 'declined'), 'resolved')
    for (const resolved of [false, true]) assert.equal(await dispute(order, '1', resolved), 'ignored')
    assert.equal(await dispute(order, '2', false), 'open')
    assert.equal(await dispute(order, '3', false), 'open')
    assert.equal(await dispute(order, '3', true, 'auto-accepted'), 'resolved')
    assert.deepEqual((await load(order)).disputes, { 1: { status: 'resolved', resolution: 'declined' }, 2: { status: 'open', resolution: null },
      3: { status: 'resolved', resolution: 'auto-accepted' } })
    assert.equal((await owned(user)).length, 1)
    assert.equal((await one("select apply_dispute_event('unknown','1',false,null) as r")).r, null)
  })

  await t.test('an account with archived enrollments can be deleted', async () => {
    const [user, order] = await bought(await course())
    await request(order)
    assert.equal(await archived(user), 1)
    await one('delete from profiles where id=$1', [user])
    assert.equal(await archived(user), 0)
  })
})

test('orders refunded before the migration keep their state', async t => {
  const at = LATER.findIndex(file => file.includes('202612260001'))
  const { db, all, one, apply, profile, course } = await openDatabase(t, [...EARLIER, ...LATER.slice(0, at)])
  const user = await profile(), order = await one("select * from start_order($1,array[$2::uuid],'old')", [user, await course()])
  await one("select fulfill_order($1,'old',10000)", [order.id])
  await one('select refund_order($1)', [order.id])
  const before = await one('select * from orders where id=$1', [order.id])
  for (let i = 0; i < 2; i++) await apply(LATER.slice(at))
  const after = await one('select * from orders where id=$1', [order.id])
  assert.deepEqual({ ...after, ...before }, after)
  assert.deepEqual([after.status, after.refund_status, after.refund_failures], ['refunded', null, 0])
  // Still in flight when the migration ran, and failed later: an admin decides, because the progress is gone.
  await db.exec('set role service_role')
  const event = async (status, reference) => (await one("select apply_refund_event('old',$1,10000,$2) as r", [status, reference])).r.outcome
  const load = () => one('select * from orders where id=$1', [order.id])
  assert.equal(await event('pending', null), 'pending') // Must not make it look like a refund with records.
  assert.equal(await event('failed', 'F'), 'failed_needs_review')
  const flagged = await load()
  assert.deepEqual([flagged.status, flagged.refund_status, flagged.refund_restored, needsAttention(flagged)], ['refunded', 'needs_attention', false, true])
  assert.match(flagged.refund_failed_reason, /not given back automatically/)
  for (const [status, reference] of [['failed', 'F'], ['pending', null], ['needs-attention', null]]) assert.equal(await event(status, reference), 'ignored', status)
  assert.deepEqual(await all('select id from enrollments where user_id=$1', [user]), [])
  await one("select resolve_refund($1,$2,'failed','seen in Paystack')", [order.id, user])
  assert.deepEqual(await all('select order_id,progress from enrollments where user_id=$1', [user]), [{ order_id: order.id, progress: 0 }])
  assert.deepEqual([(await load()).status, (await load()).refund_failed_reason, needsAttention(await load())], ['completed', null, false])
  // From here on it has records like any other order.
  await one("select request_refund($1,2,'id')", [order.id])
  assert.equal(await event('failed', 'G'), 'restored')
})

test('access left behind by an early refund belongs to the order once it is restored', async t => {
  const { db, all, one, profile, course } = await openDatabase(t)
  const user = await profile(), order = await one("select * from start_order($1,array[$2::uuid],'old')", [user, await course()])
  await one("select fulfill_order($1,'old',10000)", [order.id])
  // As 202612250002 leaves an order refunded before it: access stays, without an order.
  await one('update enrollments set order_id=null,progress=40 where user_id=$1', [user])
  await one("update orders set status='refunded' where id=$1", [order.id])
  await db.exec('set role service_role')
  await one("select resolve_refund($1,$2,'failed','seen in Paystack')", [order.id, user])
  assert.deepEqual(await all('select order_id from enrollments where user_id=$1', [user]), [{ order_id: order.id }])
  assert.deepEqual((await one('select duplicate_course_ids as d from orders where id=$1', [order.id])).d, [])
  await one("select request_refund($1,1,'id')", [order.id])
  assert.deepEqual(await all('select id from enrollments where user_id=$1', [user]), [])
})
