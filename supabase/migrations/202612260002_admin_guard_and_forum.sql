begin;

-- Safe to run again. Independent of the Edge Function: either can be deployed
-- first. The previous function reports a refused change as a generic failure.

-- The academy always keeps an admin who can sign in. The last one can be neither
-- demoted, suspended nor deleted. Two admins acting on each other touch different
-- rows, so changes are serialized: the second waits here and then checks again.
-- That check sees what the first one committed only under READ COMMITTED (the
-- default, and what the API uses), where each statement takes a new snapshot.
-- Stricter levels keep the snapshot from before the wait, so they are refused.
create or replace function public.keep_an_active_admin() returns trigger language plpgsql
set search_path = public, pg_temp as $$
begin
  if old.role='admin' and old.is_active and old.email_confirmed
    and (tg_op='DELETE' or not (new.role='admin' and new.is_active and new.email_confirmed)) then
    if current_setting('transaction_isolation') in ('repeatable read','serializable') then
      raise exception 'Removing an admin requires READ COMMITTED isolation' using errcode='0A000';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('active-admins',0));
    if not exists(select from profiles where id<>old.id and role='admin' and is_active and email_confirmed) then
      raise exception 'The last active admin must remain' using errcode='PT409';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke execute on function public.keep_an_active_admin from public, anon, authenticated;
create or replace trigger keep_an_active_admin before update of role, is_active, email_confirmed or delete
  on public.profiles for each row execute function public.keep_an_active_admin();

-- Same as 202612220002 except for who is permitted: people already enrolled keep
-- the forum after a course is unpublished, as they keep its lessons and progress.
-- Its author stays with them; a course nobody has joined appears once published.
create or replace function public.course_forum(p_user uuid,p_action text default null,p_data jsonb default '{}')
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  permitted uuid[]; course uuid; author text; body_text text;
begin
  select array_agg(id) into permitted from courses c
    where exists(select from enrollments where course_id=c.id and user_id=p_user)
      or (c.instructor_id=p_user and (c.status='published' or exists(select from enrollments where course_id=c.id)));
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
revoke execute on function public.course_forum from public, anon, authenticated;
grant execute on function public.course_forum to service_role;

commit;

notify pgrst, 'reload schema';
