begin;

-- Refunds revoke what the order granted; duplicate charges are prevented where
-- possible and flagged where not. Safe to run again.
--
-- DEPLOYMENT: apply this before the new Edge Function, which needs the columns
-- and refund_order, then deploy the function immediately. Until then the old
-- function answers an unfinished checkout with a generic 409, and the old
-- webhook ignores a payment for an order marked 'failed'.

-- The order that granted the enrollment. NULL when no completed order covers it.
alter table enrollments add column if not exists order_id uuid references orders(id) on delete set null;
create index if not exists enrollments_order_idx on enrollments(order_id) where order_id is not null;

alter table orders
  -- Paystack page for this order, so an unfinished payment is resumed, not repeated.
  add column if not exists authorization_url text,
  -- Paid courses the buyer already had when this order settled. Non-empty on a
  -- completed order means the buyer paid twice and is owed a refund.
  add column if not exists duplicate_course_ids uuid[] not null default '{}';

-- Attribute existing enrollments to the earliest completed order that covers them.
-- Orders refunded before this migration are not completed, so the access they
-- left behind keeps a NULL order_id and must be reviewed by hand.
update enrollments e set order_id=(
  select o.id from orders o join order_items i on i.order_id=o.id
  where o.user_id=e.user_id and i.course_id=e.course_id and o.status='completed'
  order by o.created_at,o.id limit 1)
where e.order_id is null and exists(
  select from orders o join order_items i on i.order_id=o.id
  where o.user_id=e.user_id and i.course_id=e.course_id and o.status='completed');

-- Surface duplicate charges that have already happened.
update orders o set duplicate_course_ids=d.courses from (
  select o2.id,array_agg(distinct i.course_id) as courses
  from orders o2 join order_items i on i.order_id=o2.id
  join enrollments e on e.user_id=o2.user_id and e.course_id=i.course_id
  where o2.status='completed' and i.price>0 and e.order_id<>o2.id
  group by o2.id) d
where d.id=o.id and o.duplicate_course_ids='{}';

-- Lock order everywhere: buyer, order, courses (by id), enrollments. The buyer
-- lock keeps a refund of one order from racing the fulfillment of another.
create or replace function public.fulfill_order(p_order uuid,p_reference text,p_kobo bigint)
returns void language plpgsql set search_path = public, pg_temp as $$
declare o orders; buyer uuid;
begin
  select user_id into strict buyer from orders where id=p_order;
  perform pg_advisory_xact_lock(hashtextextended('orders:'||buyer,0));
  -- Not "for update": that conflicts with the key locks taken through
  -- enrollments.order_id and deadlocks with save_curriculum.
  select * into strict o from orders where id=p_order for no key update;
  if o.payment_reference is distinct from p_reference or o.total*100 is distinct from p_kobo
    or (o.total>0 and p_reference is null) or o.total<0
    or o.total is distinct from (select sum(price) from order_items where order_id=o.id) then
    raise exception 'Order mismatch';
  end if;
  if o.status='completed' then return; end if;
  -- 'failed' includes superseded orders. If money arrives for one, honour it.
  if o.status not in ('pending','failed') then raise exception 'Order is not pending'; end if;
  perform 1 from courses where id in (select course_id from order_items where order_id=o.id)
    order by id for no key update;
  insert into enrollments(user_id,course_id,price_paid,order_id)
    select o.user_id,course_id,price,o.id from order_items where order_id=o.id order by course_id
    on conflict(user_id,course_id) do nothing;
  update orders set status='completed',duplicate_course_ids=array(
    select i.course_id from order_items i join enrollments e on e.user_id=o.user_id and e.course_id=i.course_id
    where i.order_id=o.id and i.price>0 and e.order_id is distinct from o.id order by i.course_id)
    where id=o.id;
end $$;

-- Raises PT409 (HTTP 409 through PostgREST) when the buyer has a pending order of
-- any age for any of these courses: only the payment provider knows whether it
-- was paid. DETAIL identifies the oldest one for the caller, which must ask the
-- provider before giving up on it: {"orderId", "resumable", "expired"}.
-- resumable: same courses and amount, with a payment page. expired: over 30 minutes old.
create or replace function public.start_order(p_user uuid,p_courses uuid[],p_reference text)
returns public.orders language plpgsql set search_path = public, pg_temp as $$
declare o orders; amount numeric; open_order uuid; same boolean; expired boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('orders:'||p_user,0));
  -- Not "for share": enrolling updates these rows (student_count), and two
  -- share holders upgrading the same row deadlock.
  perform 1 from courses where id=any(p_courses) order by id for no key update;
  select sum(coalesce(discount_price,price)) into amount from courses
    where id=any(p_courses) and status='published' and coalesce(discount_price,price)>=0
    having count(*)=cardinality(p_courses);
  if amount is null or (amount>0 and p_reference is null) then raise exception 'Invalid course selection or payment required'; end if;
  if exists(select from enrollments where user_id=p_user and course_id=any(p_courses)) then
    raise exception 'Already enrolled in one or more courses';
  end if;
  if amount>0 then
    select w.id,w.authorization_url is not null and w.total=amount and
        array(select course_id from order_items where order_id=w.id order by course_id)
          =array(select x from unnest(p_courses) x order by x),
        w.created_at<now()-interval '30 minutes'
      into open_order,same,expired from orders w
      where w.user_id=p_user and w.status='pending'
        and exists(select from order_items where order_id=w.id and course_id=any(p_courses))
      order by w.created_at,w.id limit 1;
    if found then
      raise exception 'Unfinished payment' using errcode='PT409',
        detail=json_build_object('orderId',open_order,'resumable',same,'expired',expired)::text;
    end if;
  end if;
  insert into orders(user_id,total,status,payment_method,payment_reference)
    values(p_user,amount,'pending',case when amount=0 then 'free' else 'paystack' end,
      case when amount>0 then p_reference end) returning * into o;
  insert into order_items(order_id,course_id,title,price)
    select o.id,id,title,coalesce(discount_price,price) from courses where id=any(p_courses);
  if amount=0 then
    perform fulfill_order(o.id,null,0);
    o.status := 'completed';
  end if;
  return o;
end $$;

-- Call after the payment provider accepted the refund. Removes exactly the
-- enrollments this order granted, unless another completed order of the same
-- buyer covers the course. Attempts and certificates are historical records.
-- TODO: Paystack refunds are asynchronous and its refund.processed and
-- refund.failed webhook events are not handled. Access is revoked on acceptance,
-- so a refund that fails later must be corrected by hand.
create or replace function public.refund_order(p_order uuid)
returns void language plpgsql set search_path = public, pg_temp as $$
declare o orders; buyer uuid; e record; other record;
begin
  select user_id into strict buyer from orders where id=p_order;
  perform pg_advisory_xact_lock(hashtextextended('orders:'||buyer,0));
  -- Not "for update": that conflicts with the key locks taken through
  -- enrollments.order_id and deadlocks with save_curriculum.
  select * into strict o from orders where id=p_order for no key update;
  if o.status='refunded' then return; end if;
  if o.status<>'completed' then raise exception 'Order is not completed'; end if;
  perform 1 from courses where id in (select course_id from order_items where order_id=o.id)
    order by id for no key update;
  update orders set status='refunded' where id=o.id;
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
  delete from enrollments where order_id=o.id;
end $$;

revoke execute on function fulfill_order,start_order,refund_order from public,anon,authenticated;
grant execute on function fulfill_order,start_order,refund_order to service_role;
commit;

notify pgrst, 'reload schema';
