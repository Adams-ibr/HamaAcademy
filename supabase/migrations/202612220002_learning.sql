begin;

-- The Edge Function supplies p_user from the authenticated session only.
revoke all on assignments, submissions, conversations, conversation_participants,
  messages, discussions, discussion_answers, cart_items, wishlist from anon, authenticated;
grant select,insert,update,delete on assignments, submissions, conversations,
  conversation_participants, messages, discussions, discussion_answers, cart_items, wishlist to service_role;

create function learning_lists(p_user uuid, p_list text default null, p_course uuid default null,
  p_add boolean default null) returns jsonb language plpgsql set search_path=public,pg_temp as $$
begin
  if p_list is not null then
    if p_add is null or p_course is null or p_list not in ('cart','wishlist') then
      raise exception 'Invalid list update';
    end if;
    if p_add and not exists(select from courses where id=p_course and status='published') then
      raise exception 'Course unavailable';
    end if;
    if p_list='cart' then
      if p_add then
        if exists(select from enrollments where user_id=p_user and course_id=p_course) then
          raise exception 'You are already enrolled';
        end if;
        insert into cart_items(user_id,course_id) values(p_user,p_course) on conflict do nothing;
      else
        delete from cart_items where user_id=p_user and course_id=p_course;
      end if;
    elsif p_add then
      insert into wishlist(user_id,course_id) values(p_user,p_course) on conflict do nothing;
    else
      delete from wishlist where user_id=p_user and course_id=p_course;
    end if;
  end if;
  return (select jsonb_build_object(
    'cart',coalesce(jsonb_agg(item order by added_at) filter(where list='cart'),'[]'),
    'wishlist',coalesce(jsonb_agg(item order by added_at) filter(where list='wishlist'),'[]'))
    from (
      select saved.*,jsonb_build_object('id',c.id,'slug',c.slug,'title',c.title,'thumbnail',c.thumbnail,
        'price',c.price,'discountPrice',c.discount_price,'level',c.level,'instructorName',p.name,
        'rating',c.rating,'reviewCount',c.review_count) item
      from (
        select 'cart' list,course_id,added_at from cart_items where user_id=p_user
        union all select 'wishlist',course_id,added_at from wishlist where user_id=p_user
      ) saved join courses c on c.id=saved.course_id join profiles p on p.id=c.instructor_id
      where c.status='published'
    ) records);
end $$;

create function remove_purchased_course() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  delete from cart_items where user_id=new.user_id and course_id=new.course_id;
  return new;
end $$;
create trigger remove_purchased_course after insert on enrollments
  for each row execute function remove_purchased_course();

-- Keep the instructor and split at sale time. Existing orders use the current
-- split as a baseline because earlier versions did not store it.
alter table order_items add column seller_id uuid, add column share_percent integer;
update order_items i set seller_id=c.instructor_id,
  share_percent=coalesce((select instructor_share from platform_settings where id),70)
  from courses c where i.course_id=c.id;
create function snapshot_course_sale() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  select instructor_id into new.seller_id from courses where id=new.course_id;
  new.share_percent := coalesce((select instructor_share from platform_settings where id),70);
  return new;
end $$;
create trigger snapshot_course_sale before insert on order_items for each row execute function snapshot_course_sale();
create index sales_by_seller on order_items(seller_id,order_id);

create function teaching_report(p_user uuid) returns jsonb language sql stable set search_path=public,pg_temp as $$
  with students as (
    select e.id,e.user_id as "studentId",p.name,c.title,c.id as "courseId",e.progress,e.status,e.enrolled_at as "enrolledAt"
    from enrollments e join profiles p on p.id=e.user_id join courses c on c.id=e.course_id
    where c.instructor_id=p_user
  ), sales as (
    select i.course_id as "courseId",i.title,to_char(o.created_at at time zone 'UTC','YYYY-MM') as month,
      sum(i.price) as gross,sum(round(i.price*i.share_percent/100,2)) as earnings
    from order_items i join orders o on o.id=i.order_id
    where i.seller_id=p_user and o.status='completed' and i.price>0
    group by i.course_id,i.title,month
  )
  select jsonb_build_object('students',coalesce((select jsonb_agg(s order by s."enrolledAt" desc) from students s),'[]'),
    'sales',coalesce((select jsonb_agg(s order by month desc) from sales s),'[]'))
$$;

create function course_work(p_user uuid, p_teaching boolean, p_action text default null, p_data jsonb default '{}')
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare
  a assignments; s submissions; score int; link_url text;
begin
  if p_action='create' then
    if not p_teaching or not exists(select from courses where id=(p_data->>'courseId')::uuid and instructor_id=p_user)
      then raise exception 'Course owner required'; end if;
    if coalesce(trim(p_data->>'title'),'')='' or coalesce((p_data->>'points')::int,0) not between 1 and 10000
      then raise exception 'Enter a title and valid points'; end if;
    insert into assignments(course_id,title,description,deadline,points) values(
      (p_data->>'courseId')::uuid,trim(p_data->>'title'),coalesce(p_data->>'description',''),
      (p_data->>'deadline')::timestamptz,(p_data->>'points')::int);
  elsif p_action='submit' then
    select * into a from assignments where id=(p_data->>'assignmentId')::uuid for update;
    if not found or p_teaching or not exists(select from enrollments where course_id=a.course_id and user_id=p_user)
      then raise exception 'Enrollment required'; end if;
    if a.status<>'open' or a.deadline<=now() then raise exception 'Submissions closed'; end if;
    if exists(select from submissions where assignment_id=a.id and user_id=p_user)
      then raise exception 'Already submitted'; end if;
    link_url := nullif(trim(p_data->>'link'),'');
    if link_url is not null and link_url !~ '^https?://[^[:space:]]+$' then raise exception 'Use an HTTP or HTTPS link'; end if;
    if coalesce(trim(p_data->>'text'),'')='' and link_url is null then raise exception 'Enter your answer or a link'; end if;
    insert into submissions(assignment_id,user_id,text,link) values(a.id,p_user,coalesce(p_data->>'text',''),link_url);
  elsif p_action='grade' then
    select * into s from submissions where id=(p_data->>'submissionId')::uuid for update;
    select * into a from assignments where id=s.assignment_id;
    if not p_teaching or not exists(select from courses where id=a.course_id and instructor_id=p_user)
      then raise exception 'Course owner required'; end if;
    score := (p_data->>'grade')::int;
    if score is null or score not between 0 and a.points then raise exception 'Grade outside point range'; end if;
    update submissions set grade=score,feedback=p_data->>'feedback',returned=true where id=s.id;
    insert into notifications(user_id,title,message,link)
      values(s.user_id,'Assignment graded',a.title||': '||score||'/'||a.points,'/assignments');
  elsif p_action is not null then raise exception 'Invalid assignment action';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',w.id,'courseId',w.course_id,'course',c.title,'title',w.title,'description',w.description,
    'points',w.points,'deadline',w.deadline,'status',w.status,
    'submissions',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',p.name,'text',r.text,'link',r.link,
      'grade',r.grade,'feedback',r.feedback,'submittedAt',r.submitted_at) order by r.submitted_at desc)
      from submissions r join profiles p on p.id=r.user_id where r.assignment_id=w.id and (p_teaching or r.user_id=p_user)),'[]')
    ) order by w.deadline nulls last,w.title)
    from assignments w join courses c on c.id=w.course_id
    where case when p_teaching then c.instructor_id=p_user
      else exists(select from enrollments e where e.user_id=p_user and e.course_id=c.id) end),'[]');
end $$;

create function course_forum(p_user uuid,p_action text default null,p_data jsonb default '{}')
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare
  permitted uuid[]; course uuid; author text; body_text text;
begin
  select array_agg(id) into permitted from courses c where c.status='published' and
    (c.instructor_id=p_user or exists(select from enrollments where course_id=c.id and user_id=p_user));
  if p_action is not null then
    select name into strict author from profiles where id=p_user;
    body_text := trim(p_data->>'body');
    if coalesce(body_text,'')='' then raise exception 'Message required'; end if;
    if p_action='reply' then
      select course_id into course from discussions where id=(p_data->>'discussionId')::uuid;
    else course := (p_data->>'courseId')::uuid;
    end if;
    if (course=any(permitted)) is not true then raise exception 'Course membership required'; end if;
    if p_action='reply' then
      insert into discussion_answers(discussion_id,author_id,author_name,text)
        values((p_data->>'discussionId')::uuid,p_user,author,body_text);
    elsif p_action='post' and coalesce(trim(p_data->>'title'),'')<>'' then
      insert into discussions(course_id,author_id,author_name,title,body)
        values(course,p_user,author,trim(p_data->>'title'),body_text);
    else raise exception 'Question title required';
    end if;
  end if;
  return jsonb_build_object(
    'courses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title) order by title) from courses where id=any(permitted)),'[]'),
    'topics',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'courseId',d.course_id,'title',d.title,
      'body',d.body,'author',d.author_name,'createdAt',d.created_at,
      'answers',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'author',r.author_name,'text',r.text,'createdAt',r.created_at)
        order by r.created_at) from discussion_answers r where r.discussion_id=d.id),'[]')) order by d.created_at desc)
      from discussions d where d.course_id=any(permitted)),'[]'));
end $$;

alter table conversations add column direct_pair text unique;
create function course_mail(p_user uuid,p_peer uuid default null,p_text text default null)
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare
  peers uuid[]; thread uuid; pair text;
begin
  select array_agg(distinct p.id) into peers from enrollments e join courses c on c.id=e.course_id
    join profiles p on p.id=case when c.instructor_id=p_user then e.user_id else c.instructor_id end
    where (p_user=c.instructor_id or e.user_id=p_user) and p.id<>p_user and p.is_active;
  if p_peer is not null then
    if (p_peer=any(peers)) is not true then raise exception 'No shared enrollment'; end if;
    pair := least(p_user,p_peer)::text||':'||greatest(p_user,p_peer)::text;
    if p_text is not null then
      if length(trim(p_text)) not between 1 and 5000 then raise exception 'Enter 1–5000 characters'; end if;
      insert into conversations(direct_pair) values(pair) on conflict(direct_pair)
        do update set last_message_at=now() returning id into thread;
      insert into conversation_participants(conversation_id,user_id) values(thread,p_user),(thread,p_peer)
        on conflict do nothing;
      insert into messages(conversation_id,from_id,to_id,text) values(thread,p_user,p_peer,trim(p_text));
    end if;
    update messages set is_read=true where to_id=p_user and from_id=p_peer and not is_read;
  end if;
  return jsonb_build_object(
    'contacts',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'title',p.title,
      'unread',(select count(*) from messages where to_id=p_user and from_id=p.id and not is_read),
      'last',recent.text,'at',recent.created_at) order by recent.created_at desc nulls last,p.name)
      from profiles p left join lateral (select text,created_at from messages where
        (from_id=p.id and to_id=p_user) or (from_id=p_user and to_id=p.id)
        order by created_at desc limit 1) recent on true where p.id=any(peers)),'[]'),
    'messages',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'text',m.text,'fromId',m.from_id,'createdAt',m.created_at)
      order by m.created_at) from messages m where (m.from_id=p_user and m.to_id=p_peer)
      or (m.to_id=p_user and m.from_id=p_peer)),'[]'));
end $$;
create index message_peers on messages(from_id,to_id,created_at desc);

create function catalogue_totals() returns jsonb language sql stable set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'students',(select count(distinct user_id) from enrollments),
    'instructors',(select count(*) from profiles where role='instructor' and is_active),
    'courses',(select count(*) from courses where status='published'),
    'certificates',(select count(*) from certificates))
$$;
revoke execute on function catalogue_totals from public,anon,authenticated;
grant execute on function catalogue_totals to service_role;

revoke execute on function learning_lists,remove_purchased_course,snapshot_course_sale,teaching_report,
  course_work,course_forum,course_mail from public,anon,authenticated;
grant execute on function learning_lists,teaching_report,course_work,course_forum,course_mail to service_role;
commit;
