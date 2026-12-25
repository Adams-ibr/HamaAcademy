begin;

-- A course always belongs to an instructor or admin. The Edge Function's own checks
-- can be overtaken by another request, so the database decides. Rows that already
-- break the rule are left alone. Suspending an owner is not a role change and stays
-- possible, and deleting one is still refused by the foreign key.
--
-- Safe to run again. DEPLOYMENT: apply before the new Edge Function, which leaves the
-- check on demotion to this file. The previous one reports a refusal as a general error.
--
-- PT409 and PT422 reach the client as those HTTP statuses.

-- The update already holds the lock on this profile. A course being given to it holds
-- the same lock (below), so its owner either sees the new role or is seen here. That
-- needs READ COMMITTED (the default, and what the API uses).
create or replace function public.keep_course_owner_role() returns trigger language plpgsql
set search_path = public, pg_temp as $$
begin
  if old.role in ('instructor','admin') and new.role not in ('instructor','admin')
    and exists(select from courses where instructor_id=old.id) then
    raise exception 'This user owns courses' using errcode='PT409',detail='USER_OWNS_COURSES';
  end if;
  return new;
end $$;
create or replace trigger keep_course_owner_role before update of role
  on public.profiles for each row execute function public.keep_course_owner_role();

-- Runs after the counter triggers of 202612250005 (by name), which lock the old and
-- new owner in order. Not "for share": two holders that then update the row deadlock.
create or replace function public.course_owner_is_author() returns trigger language plpgsql
set search_path = public, pg_temp as $$
declare owner_role app_role;
begin
  if tg_op='UPDATE' and new.instructor_id is not distinct from old.instructor_id then return null; end if;
  select role into owner_role from profiles where id=new.instructor_id for no key update;
  if owner_role not in ('instructor','admin') then
    raise exception 'The course owner must be an instructor or admin' using errcode='PT422',detail='INVALID_COURSE_OWNER';
  end if;
  return null;
end $$;
create or replace trigger courses_owner_is_author after insert or update of instructor_id
  on public.courses for each row execute function public.course_owner_is_author();

revoke execute on function keep_course_owner_role,course_owner_is_author from public,anon,authenticated;
commit;
