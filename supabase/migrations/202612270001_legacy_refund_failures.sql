begin;

-- A refund that fails for an order refunded before 202612260001 no longer gives
-- access back by itself: no enrollments were archived, so the learner would return
-- without progress. The order is flagged, and an admin settles it with resolve_refund.
-- And access that is given back always belongs to the order that pays for it.
--
-- An admin's decision also applies only to the refund the admin was looking at, and
-- cannot contradict money that Paystack reported as returned, unless Paystack has
-- since reported that refund as failed.
--
-- Safe to run again. If 202612260001 is ever run again, run this file after it:
-- that one installs the earlier versions of three functions.
--
-- DEPLOYMENT: apply after 202612260001 and before the new Edge Function, which calls
-- settle_refund. The previous function keeps working through resolve_refund.

-- As in 202612260001, except that enrollments without an order are linked.
create or replace function public.restore_refunded_order(p_order uuid)
returns void language plpgsql set search_path = public, pg_temp as $$
declare o orders; buyer uuid; saved revoked_enrollments; cert uuid;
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
    select coalesce((select r.id from revoked_enrollments r where r.order_id=o.id and r.course_id=i.course_id limit 1),gen_random_uuid()),o.user_id,i.course_id,i.price,o.id,now()
      from order_items i where i.order_id=o.id order by i.course_id
    on conflict(user_id,course_id) do nothing;
  -- Access that no order accounts for, left behind by a refund from before
  -- 202612250002, belongs to this order again, so that a later refund removes it.
  update enrollments e set order_id=o.id from order_items i
    where i.order_id=o.id and e.user_id=o.user_id and e.course_id=i.course_id and e.order_id is null;
  for saved in with gone as (delete from revoked_enrollments where order_id=o.id returning *)
      select * from gone order by course_id loop
    -- The course may have been edited meanwhile. record_progress drops lessons that
    -- are gone, recomputes progress and issues a certificate that is now due.
    select id into cert from certificates where user_id=o.user_id and course_id=saved.course_id;
    update enrollments e set enrolled_at=least(e.enrolled_at,saved.enrolled_at),
      completed_lessons=coalesce(e.completed_lessons,'{}')||saved.completed_lessons,
      progress=greatest(case when e.status='completed' then e.progress end,
        case when saved.status='completed' then saved.progress end,0),
      status=case when saved.status='completed' then saved.status else e.status end,
      current_lesson_id=coalesce(e.current_lesson_id,(select l.id from lessons l join course_sections s on s.id=l.section_id
        where l.id=saved.current_lesson_id and s.course_id=saved.course_id)),
      certificate_id=cert,certificate_issued=cert is not null
      where e.user_id=o.user_id and e.course_id=saved.course_id;
    perform record_progress(o.user_id,saved.course_id,'{}',null);
  end loop;
  -- As in fulfill_order.
  update orders set status='completed',refund_status='failed',refund_status_at=now(),refund_restored=true,duplicate_course_ids=array(
    select i.course_id from order_items i join enrollments e on e.user_id=o.user_id and e.course_id=i.course_id
    where i.order_id=o.id and i.price>0 and e.order_id is distinct from o.id order by i.course_id)
    where id=o.id;
end $$;

-- As in 202612260001, except for orders refunded before it: their failure sets
-- needs_attention and returns the outcome failed_needs_review. Such an order was
-- not requested through request_refund and has nothing archived; its refund_status
-- alone does not tell, because a late "pending" event may have set it.
create or replace function public.apply_refund_event(p_reference text,p_status text,p_kobo bigint,p_refund_reference text)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare o orders; outcome text := 'ignored'; returned bigint; settled jsonb; ref_key text := coalesce(p_refund_reference,'');
begin
  select * into o from orders where payment_reference=p_reference;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('orders:'||o.user_id,0));
  select * into strict o from orders where id=o.id for no key update;
  select coalesce(sum(value::bigint),0) into returned from jsonb_each_text(o.refunds_processed);

  if p_status in ('pending','processing') then
    -- These carry no reference. Soon after a failed or partial refund one is most
    -- likely a late event of that refund; later it announces another.
    if o.refund_status is null or o.refund_status in ('failed','partial') and o.refund_status_at<now()-interval '1 hour' then
      update orders set refund_status='pending',refund_status_at=now() where id=o.id;
      outcome := 'pending';
    end if;
  elsif p_status='needs-attention' then
    if o.refund_status is null or o.refund_status in ('pending','partial','failed')
      and not coalesce(p_refund_reference=any(o.refund_failed_references),false)
      and (o.refund_status<>'failed' or p_refund_reference is not null) then
      update orders set refund_status='needs_attention',refund_status_at=now(),refund_failed_reason=null where id=o.id;
      outcome := 'needs_attention';
    end if;
  elsif p_status='failed' then
    if p_refund_reference=any(o.refund_failed_references) then
      null; -- Already handled.
    elsif o.refund_status='processed' or o.refunds_processed ? p_refund_reference then
      update orders set refund_alert='failed_after_processed' where id=o.id;
      outcome := 'failed_after_processed';
    elsif p_refund_reference is null and o.refund_failures>0 then
      update orders set refund_alert='failed_unidentified' where id=o.id;
      outcome := 'failed_unidentified';
    elsif o.status='refunded' and p_kobo<o.total*100-returned then
      outcome := 'partial_failed'; -- Another, smaller refund: the full one is still open.
    elsif o.status='refunded' and o.refund_requested_at is null
      and not exists(select from revoked_enrollments where order_id=o.id) then
      -- Refunded before 202612260001: what the refund removed was not kept, so
      -- giving access back would lose the progress. An admin decides.
      update orders set refund_status='needs_attention',refund_status_at=now(),refund_failures=refund_failures+1,refund_reference=p_refund_reference,
        refund_failed_reason='Paystack could not complete the refund. It was made before refund records were kept, so access was not given back automatically. Check it in the Paystack dashboard, then record the outcome.'
        where id=o.id;
      outcome := 'failed_needs_review';
    else
      if o.status='refunded' then
        perform restore_refunded_order(o.id);
        outcome := 'restored';
      else
        update orders set refund_restored=false where id=o.id;
        outcome := 'failed';
      end if;
      update orders set refund_status='failed',refund_status_at=now(),refund_failures=refund_failures+1,refund_reference=p_refund_reference,
        refund_failed_reason='Paystack could not complete the refund. See the refund in the Paystack dashboard for the reason.'
        where id=o.id;
    end if;
    if p_refund_reference is not null and outcome<>'ignored' then
      update orders set refund_failed_references=array_append(refund_failed_references,p_refund_reference) where id=o.id;
    end if;
  elsif p_status='processed' and o.refund_status is distinct from 'processed' then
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
        update orders set status='refunded',refund_status='processed',refund_status_at=now(),refund_failed_reason=null,
          refund_alert=null where id=o.id;
      else
        update orders set refund_status='partial',refund_status_at=now() where id=o.id and status<>'refunded';
        outcome := 'partial';
      end if;
      update orders set refunds_processed=settled,refund_reference=p_refund_reference where id=o.id;
    end if;
  end if;
  if outcome<>'ignored' then update orders set attention_resolved_at=null where id=o.id; end if;
  return jsonb_build_object('orderId',o.id,'userId',o.user_id,'outcome',outcome);
end $$;

-- An admin's decision, after checking Paystack: 'processed' (the money is back;
-- access ends), 'failed' (it is not; access returns) or 'dismissed' (seen; nothing
-- changes). p_expected is the refund_status the admin saw, 'none' for no status, or
-- NULL to skip that check. p_override allows reversing an earlier decision, or
-- a full refund that Paystack reported as processed and later as failed. PT409 reaches the client as HTTP 409, with a
-- code for it in DETAIL. Returns the refund status.
create or replace function public.settle_refund(p_order uuid,p_actor uuid,p_outcome text,p_note text,p_expected text,p_override boolean)
returns text language plpgsql set search_path = public, pg_temp as $$
declare o orders; buyer uuid; returned bigint; decided text;
begin
  if coalesce(trim(p_note),'')='' or p_outcome is null or p_outcome not in ('processed','failed','dismissed') then
    raise exception 'Outcome and note required';
  end if;
  select user_id into strict buyer from orders where id=p_order;
  perform pg_advisory_xact_lock(hashtextextended('orders:'||buyer,0));
  select * into strict o from orders where id=p_order for no key update;
  if p_expected<>coalesce(o.refund_status,'none') then
    raise exception 'This refund changed since you loaded it. Reload and check it again.' using errcode='PT409',detail='REFUND_STATE_CHANGED';
  end if;
  if o.status not in ('completed','refunded') or o.status='completed' and o.refund_status is null and o.disputes='{}' then
    raise exception 'This order has no refund or dispute to resolve.' using errcode='PT409';
  end if;
  if p_outcome='dismissed' and o.refund_status in ('pending','needs_attention') then
    raise exception 'This refund is still open. Record whether it was processed or failed.' using errcode='PT409';
  end if;
  select coalesce(sum(value::bigint),0) into returned from jsonb_each_text(o.refunds_processed);
  if p_outcome='failed' and o.refund_status='processed' and returned>=o.total*100
    and not (coalesce(p_override,false) and o.refund_alert is not distinct from 'failed_after_processed') then
    raise exception 'Paystack reported this refund as processed, so it cannot be recorded as failed.' using errcode='PT409',detail='REFUND_SETTLED';
  end if;
  -- An event that changed something since then clears attention_resolved_at.
  if o.attention_resolved_at is not null and p_outcome<>'dismissed' and not coalesce(p_override,false) then
    select n->>'outcome' into decided from jsonb_array_elements(o.refund_notes) with ordinality as x(n,i)
      where n->>'outcome'<>'dismissed' order by i desc limit 1;
    if decided<>p_outcome and decided=o.refund_status then
      raise exception 'An admin already recorded the opposite outcome for this refund.' using errcode='PT409',detail='REFUND_ALREADY_RESOLVED';
    end if;
  end if;
  if p_outcome='processed' then
    perform refund_order(o.id);
    update orders set refund_status='processed',refund_status_at=now(),refund_failed_reason=null where id=o.id;
  elsif p_outcome='failed' then
    if o.status='refunded' then
      update orders set refund_status='pending' where id=o.id; -- Even if it was settled.
      perform restore_refunded_order(o.id);
    end if;
    -- The reason described the open refund; the note now says what happened.
    update orders set refund_status='failed',refund_status_at=now(),refund_failures=refund_failures+1,refund_failed_reason=null where id=o.id;
  end if;
  update orders set refund_alert=null,attention_resolved_at=now(),refund_notes=refund_notes||jsonb_build_object(
    'at',now(),'by',p_actor,'outcome',p_outcome,'note',trim(p_note)) where id=o.id returning * into o;
  return o.refund_status;
end $$;

-- For the previous Edge Function. The signature stays, so that 202612260001, which
-- names resolve_refund without arguments, can still be run again.
create or replace function public.resolve_refund(p_order uuid,p_actor uuid,p_outcome text,p_note text)
returns text language sql set search_path = public, pg_temp as $$
  select settle_refund(p_order,p_actor,p_outcome,p_note,null,false)
$$;

revoke execute on function restore_refunded_order,apply_refund_event,settle_refund,resolve_refund from public,anon,authenticated;
grant execute on function restore_refunded_order,apply_refund_event,settle_refund,resolve_refund to service_role;
commit;

notify pgrst, 'reload schema';
