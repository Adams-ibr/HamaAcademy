-- OPTIONAL. Nothing else depends on this migration.
--
-- WARNING: it OVERWRITES the stored counters below with real counts, including
-- any figures typed in by hand, and keeps them current from then on:
--   courses.student_count     enrollments in the course
--   profiles.student_count    distinct students across the instructor's courses
--   profiles.course_count     the instructor's published courses
--   categories.course_count   published courses in the category
--
-- Requires 202612250002: the earlier start_order deadlocks with these triggers.
begin;

-- Recounts from the source rows. Rows are locked first, in id order, so that the
-- counts (a later statement, so a fresh snapshot) include concurrent commits.
create or replace function public.refresh_catalog_counters(p_courses uuid[], p_instructors uuid[], p_categories uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.courses where id = any (p_courses) order by id for no key update;
  update public.courses c
  set student_count = n.total
  from (select x.id, (select count(*) from public.enrollments e where e.course_id = x.id)::integer as total from unnest(p_courses) as x (id)) n
  where c.id = n.id and c.student_count <> n.total;

  perform 1 from public.profiles where id = any (p_instructors) order by id for no key update;
  update public.profiles p
  set student_count = n.students, course_count = n.courses
  from (
    select x.id,
      (select count(distinct e.user_id) from public.enrollments e join public.courses c on c.id = e.course_id where c.instructor_id = x.id)::integer as students,
      (select count(*) from public.courses c where c.instructor_id = x.id and c.status = 'published')::integer as courses
    from unnest(p_instructors) as x (id)
  ) n
  where p.id = n.id and (p.student_count, p.course_count) is distinct from (n.students, n.courses);

  perform 1 from public.categories where id = any (p_categories) order by id for no key update;
  update public.categories g
  set course_count = n.total
  from (select x.id, (select count(*) from public.courses c where c.category_id = x.id and c.status = 'published')::integer as total from unnest(p_categories) as x (id)) n
  where g.id = n.id and g.course_count <> n.total;
end;
$$;

create or replace function public.enrollments_refresh_counters()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_courses uuid[];
begin
  select array_agg(distinct course_id) into v_courses from changed;
  if v_courses is not null then
    perform public.refresh_catalog_counters(
      v_courses,
      array(select distinct c.instructor_id from public.courses c where c.id = any (v_courses)),
      '{}'
    );
  end if;
  return null;
end;
$$;

create or replace function public.courses_refresh_counters()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_instructors uuid[] := '{}';
  v_categories uuid[] := '{}';
begin
  if tg_op <> 'INSERT' then
    v_instructors := v_instructors || old.instructor_id;
    v_categories := v_categories || old.category_id;
  end if;
  if tg_op <> 'DELETE' then
    v_instructors := v_instructors || new.instructor_id;
    v_categories := v_categories || new.category_id;
  end if;
  perform public.refresh_catalog_counters('{}', v_instructors, v_categories);
  return null;
end;
$$;

drop trigger if exists enrollments_counters_insert on public.enrollments;
create trigger enrollments_counters_insert after insert on public.enrollments
  referencing new table as changed for each statement execute function public.enrollments_refresh_counters();
drop trigger if exists enrollments_counters_delete on public.enrollments;
create trigger enrollments_counters_delete after delete on public.enrollments
  referencing old table as changed for each statement execute function public.enrollments_refresh_counters();

drop trigger if exists courses_counters_insert_delete on public.courses;
create trigger courses_counters_insert_delete after insert or delete on public.courses
  for each row execute function public.courses_refresh_counters();
drop trigger if exists courses_counters_update on public.courses;
create trigger courses_counters_update after update of status, instructor_id, category_id on public.courses
  for each row
  when ((old.status, old.instructor_id, old.category_id) is distinct from (new.status, new.instructor_id, new.category_id))
  execute function public.courses_refresh_counters();

revoke all on function public.refresh_catalog_counters(uuid[], uuid[], uuid[]) from public, anon, authenticated;
revoke all on function public.enrollments_refresh_counters() from public, anon, authenticated;
revoke all on function public.courses_refresh_counters() from public, anon, authenticated;
grant execute on function public.refresh_catalog_counters(uuid[], uuid[], uuid[]) to service_role;

select public.refresh_catalog_counters(
  array(select id from public.courses),
  array(select id from public.profiles),
  array(select id from public.categories)
);

commit;
