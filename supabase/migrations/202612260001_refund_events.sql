begin;

-- Paystack settles refunds later and may fail them. Access is still removed when
-- a refund is accepted, but the enrollments are now archived, so that a failed
-- refund gives them back with their progress.
--
-- Safe to run again. If 202612250002 is ever run again, run this file after it:
-- that one installs the earlier refund_order, which deletes without archiving.
--
-- DEPLOYMENT: apply this before the new Edge Function. The old function keeps
-- working with it, but ignores refund events.
--
-- Orders refunded before this migration are not changed: refund_status stays NULL
-- and nothing was archived. If Paystack still reports such a refund as failed, the
-- buyer is enrolled again, without the earlier progress.

alter table orders
  -- NULL: no refund known. pending: accepted, not settled. needs_attention:
  -- Paystack waits for the buyer's bank details. processed: the full amount was
  -- returned. failed: nothing was returned. partial: part of it was returned.
  add column if not exists refund_status text
    check (refund_status in ('pending','needs_attention','processed','failed','partial')),
  -- When it was requested through this app. NULL for refunds made in the dashboard.
  add column if not exists refund_requested_at timestamptz,
  -- Paystack's refund id, known only for refunds requested through this app.
  add column if not exists refund_id text,
  -- The processor's reference from the latest settled or failed refund event.
  add column if not exists refund_reference text,
  add column if not exists refund_failed_reason text,
  -- Tells request_refund that a failure arrived before Paystack's reply was handled.
  add column if not exists refund_failures integer not null default 0,
  -- Failures already handled: a repeated event must not undo a later refund.
  add column if not exists refund_failed_references text[] not null default '{}',
  -- Settled refunds, {"reference": kobo}, so that a repeated event counts once.
  add column if not exists refunds_processed jsonb not null default '{}',
  add column if not exists dispute_id text,
  add column if not exists dispute_status text check (dispute_status in ('open','resolved')),
  -- Paystack's word for the outcome. 'declined' means the buyer's claim was refused.
  add column if not exists dispute_resolution text;

-- Enrollments removed by a refund. A separate table, so that nothing that checks
-- enrollments can mistake one of these for access.
create table if not exists revoked_enrollments(
  id uuid primary key, -- of the enrollment
  user_id uuid not null references profiles(id) on delete cascade,
  course_id uuid not null references courses(id) on delete cascade,
  order_id uuid not null references orders(id) on delete cascade,
  enrolled_at timestamptz not null,
  progress integer not null,
  status enrollment_status not null,
  completed_lessons text[] not null,
  current_lesson_id uuid,
  revoked_at timestamptz not null default now()
);
create index if not exists revoked_enrollments_user_idx on revoked_enrollments(user_id,course_id);
create index if not exists revoked_enrollments_course_idx on revoked_enrollments(course_id);
create index if not exists revoked_enrollments_order_idx on revoked_enrollments(order_id);
alter table revoked_enrollments enable row level security;
revoke all on revoked_enrollments from public,anon,authenticated;
grant select,insert,update,delete on revoked_enrollments to service_role;

-- Lock order everywhere, as in 202612250002: buyer, order, courses (by id),
-- enrollments. "For no key update", because "for update" deadlocks with save_curriculum.

-- Removes exactly the enrollments this order granted, unless another completed
-- order of the same buyer covers the course. Attempts and certificates are
-- historical records.
create or replace function public.refund_order(p_order uuid)
returns void language plpgsql set search_path = public, pg_temp as $$
declare o orders; buyer uuid; e record; other record;
begin
  select user_id into strict buyer from orders where id=p_order;
  perform pg_advisory_xact_lock(hashtextextended('orders:'||buyer,0));
  select * into strict o from orders where id=p_order for no key update;
  if o.status='refunded' then return; end if;
  if o.status<>'completed' then raise exception 'Order is not completed'; end if;
  perform 1 from courses where id in (select course_id from order_items where order_id=o.id)
    order by id for no key update;
  update orders set status='refunded',refund_status='pending',refund_failed_reason=null where id=o.id;
  for e in select id,course_id from enrollments where order_id=o.id order by course_id loop
    select w.id,i.price into other from orders w join order_items i on i.order_id=w.id
      where w.user_id=o.user_id and w.status='completed' and i.course_id=e.course_id
      order by w.created_at,w.id limit 1;
    if found then
      update enrollments set order_id=other.id,price_paid=other.price where id=e.id;
      -- That order now pays for the course, so it is no longer a duplicate.
      update orders set duplicate_course_ids=array_remove(duplicate_course_ids,e.course_id) where id=other.id;
    end if;
  end loop;
  with gone as (delete from enrollments where order_id=o.id returning *)
  insert into revoked_enrollments(id,user_id,course_id,order_id,enrolled_at,progress,status,completed_lessons,current_lesson_id)
    select id,user_id,course_id,order_id,enrolled_at,progress,status,coalesce(completed_lessons,'{}'),current_lesson_id from gone;
end $$;

-- Call after Paystack accepted a refund. p_failures is refund_failures as read
-- before asking Paystack: if it has grown, this refund has already failed and
-- access must stay. p_processed: Paystack says the money is already back.
-- Returns the refund status.
create or replace function public.request_refund(p_order uuid,p_failures integer,p_refund_id text,p_processed boolean)
returns text language plpgsql set search_path = public, pg_temp as $$
declare o orders; buyer uuid;
begin
  select user_id into strict buyer from orders where id=p_order;
  perform pg_advisory_xact_lock(hashtextextended('orders:'||buyer,0));
  select * into strict o from orders where id=p_order for no key update;
  if o.status='completed' and o.refund_failures>p_failures and not p_processed then return 'failed'; end if;
  perform refund_order(o.id);
  update orders set refund_requested_at=now(),refund_id=coalesce(p_refund_id,refund_id),
    refund_status=case when p_processed then 'processed' else refund_status end
    where id=o.id returning * into o;
  return o.refund_status;
end $$;

-- Undoes refund_order after the refund failed: the order is completed again and
-- its buyer has every course on it, with the progress they had.
create or replace function public.restore_refunded_order(p_order uuid)
returns void language plpgsql set search_path = public, pg_temp as $$
declare o orders; buyer uuid; item record; saved record; valid text[]; cert uuid;
begin
  select user_id into strict buyer from orders where id=p_order;
  perform pg_advisory_xact_lock(hashtextextended('orders:'||buyer,0));
  select * into strict o from orders where id=p_order for no key update;
  if o.status<>'refunded' then return; end if;
  if o.refund_status='processed' then raise exception 'Order has been refunded'; end if;
  perform 1 from courses where id in (select course_id from order_items where order_id=o.id)
    order by id for no key update;
  -- One statement for all courses: the counter triggers then lock instructors in
  -- order. A buyer who enrolled again meanwhile keeps that enrollment.
  insert into enrollments(id,user_id,course_id,price_paid,order_id,enrolled_at)
    select coalesce((select r.id from revoked_enrollments r where r.user_id=o.user_id and r.course_id=i.course_id
        order by r.revoked_at desc,r.id limit 1),gen_random_uuid()),o.user_id,i.course_id,i.price,o.id,now()
      from order_items i where i.order_id=o.id order by i.course_id
    on conflict(user_id,course_id) do nothing;
  for item in select course_id from order_items where order_id=o.id order by course_id loop
    -- Any archived row for the course, not only this order's: another order may
    -- have taken the enrollment over and been refunded since.
    with gone as (delete from revoked_enrollments where user_id=o.user_id and course_id=item.course_id returning *)
    select count(*) as found,min(enrolled_at) as enrolled_at,
        bool_or(status='completed') as completed,max(progress) filter(where status='completed') as progress,
        array(select distinct x from gone g,unnest(g.completed_lessons) x) as lessons,
        (array_agg(current_lesson_id order by revoked_at desc,id))[1] as current_lesson
      into saved from gone;
    continue when saved.found=0;
    -- The course may have been edited meanwhile: same rules as save_curriculum.
    select coalesce(array_agg(l.id::text),'{}') into valid
      from lessons l join course_sections s on s.id=l.section_id where s.course_id=item.course_id;
    select id into cert from certificates where user_id=o.user_id and course_id=item.course_id;
    update enrollments e set enrolled_at=least(e.enrolled_at,saved.enrolled_at),completed_lessons=r.done,
      progress=case when saved.completed or e.status='completed'
        then greatest(saved.progress,case when e.status='completed' then e.progress end)
        else coalesce(100*cardinality(r.done)/nullif(cardinality(valid),0),0) end,
      status=(case when saved.completed or e.status='completed'
          or cardinality(r.done)>0 and cardinality(r.done)=cardinality(valid)
        then 'completed' else 'active' end)::enrollment_status,
      current_lesson_id=coalesce(e.current_lesson_id,
        case when saved.current_lesson::text=any(valid) then saved.current_lesson end),
      certificate_id=cert,certificate_issued=cert is not null
      from (select array(select distinct x from enrollments n,unnest(n.completed_lessons||saved.lessons) x
        where n.user_id=o.user_id and n.course_id=item.course_id and x=any(valid)) as done) r
      where e.user_id=o.user_id and e.course_id=item.course_id;
  end loop;
  -- As in fulfill_order.
  update orders set status='completed',refund_status='failed',duplicate_course_ids=array(
    select i.course_id from order_items i join enrollments e on e.user_id=o.user_id and e.course_id=i.course_id
    where i.order_id=o.id and i.price>0 and e.order_id is distinct from o.id order by i.course_id)
    where id=o.id;
end $$;

-- Applies a Paystack refund event. Events may be repeated or arrive in any order,
-- and carry no refund id. Rules:
--   * the full amount returned is final, and removes access whoever asked for it;
--   * a failure gives back what a request removed;
--   * the other statuses, and partial refunds, never change access.
-- p_kobo is NULL when the event had no usable amount. Returns NULL for an unknown
-- payment, otherwise {"orderId","userId","outcome"} with outcome one of
-- ignored, pending, needs_attention, partial, partial_failed, failed, restored,
-- processed, revoked.
create or replace function public.apply_refund_event(p_reference text,p_status text,p_kobo bigint,p_refund_reference text)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare o orders; outcome text := 'ignored'; returned bigint; settled jsonb; ref_key text := coalesce(p_refund_reference,'');
begin
  select * into o from orders where payment_reference=p_reference;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('orders:'||o.user_id,0));
  select * into strict o from orders where id=o.id for no key update;
  select coalesce(sum(value::bigint),0) into returned from jsonb_each_text(o.refunds_processed);

  if o.refund_status='processed' then
    null; -- Final.
  elsif p_status in ('pending','processing') then
    if o.refund_status is null then
      update orders set refund_status='pending' where id=o.id;
      outcome := 'pending';
    end if;
  elsif p_status='needs-attention' then
    if o.refund_status is null or o.refund_status in ('pending','partial') then
      update orders set refund_status='needs_attention' where id=o.id;
      outcome := 'needs_attention';
    end if;
  elsif p_status='failed' then
    if p_refund_reference=any(o.refund_failed_references) or o.refunds_processed ? p_refund_reference then
      null; -- Already handled.
    elsif o.status='refunded' and p_kobo<o.total*100-returned then
      outcome := 'partial_failed'; -- Another, smaller refund: the full one is still open.
    else
      if o.status='refunded' then
        perform restore_refunded_order(o.id);
        outcome := 'restored';
      else
        outcome := 'failed';
      end if;
      update orders set refund_status='failed',refund_failures=refund_failures+1,refund_reference=p_refund_reference,
        refund_failed_reason='Paystack could not complete the refund. See the refund in the Paystack dashboard for the reason.'
        where id=o.id;
    end if;
    if p_refund_reference is not null and outcome<>'ignored' then
      update orders set refund_failed_references=array_append(refund_failed_references,p_refund_reference) where id=o.id;
    end if;
  elsif p_status='processed' then
    -- Without a reference, repeats cannot be told apart, so only the largest counts.
    settled := o.refunds_processed||jsonb_build_object(ref_key,
      greatest(coalesce(p_kobo,0),coalesce((o.refunds_processed->>ref_key)::bigint,0)));
    if settled<>o.refunds_processed then
      select sum(value::bigint) into returned from jsonb_each_text(settled);
      if returned>=o.total*100 then
        outcome := 'processed';
        if o.status='completed' then
          perform refund_order(o.id);
          outcome := 'revoked';
        end if;
        -- An unfinished order too: its late charge.success must not grant access.
        update orders set status='refunded',refund_status='processed',refund_failed_reason=null where id=o.id;
      else
        update orders set refund_status=case when status='refunded' then refund_status else 'partial' end where id=o.id;
        outcome := 'partial';
      end if;
      update orders set refunds_processed=settled,refund_reference=p_refund_reference where id=o.id;
    end if;
  end if;
  return jsonb_build_object('orderId',o.id,'userId',o.user_id,'outcome',outcome);
end $$;

-- Records a dispute (chargeback) for an admin to look at; access does not change.
-- Repeats return outcome "ignored". NULL for an unknown payment.
create or replace function public.apply_dispute_event(p_reference text,p_dispute text,p_resolved boolean,p_resolution text)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare o orders; outcome text := 'ignored';
begin
  select * into o from orders where payment_reference=p_reference for no key update;
  if not found then return null; end if;
  -- A late reminder does not reopen the same dispute.
  if (o.dispute_id is distinct from p_dispute or o.dispute_status is distinct from 'resolved')
    and (o.dispute_id,o.dispute_status) is distinct from (p_dispute,case when p_resolved then 'resolved' else 'open' end) then
    update orders set dispute_id=p_dispute,dispute_status=case when p_resolved then 'resolved' else 'open' end,
      dispute_resolution=p_resolution where id=o.id;
    outcome := case when p_resolved then 'resolved' else 'open' end;
  end if;
  return jsonb_build_object('orderId',o.id,'userId',o.user_id,'outcome',outcome);
end $$;

revoke execute on function refund_order,request_refund,restore_refunded_order,apply_refund_event,apply_dispute_event
  from public,anon,authenticated;
grant execute on function refund_order,request_refund,restore_refunded_order,apply_refund_event,apply_dispute_event
  to service_role;
commit;

notify pgrst, 'reload schema';
