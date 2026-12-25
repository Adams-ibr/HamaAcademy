begin;

-- An email change waits here until the new address is verified. Its link reuses
-- confirmation_token_*; the old address stays in force until then.
alter table public.profiles add column if not exists pending_email text;

-- Rate-limit counters. Keys are hashes: no addresses or emails are stored.
create table if not exists public.auth_throttle (
  key text primary key,
  hits integer not null,
  expires_at timestamptz not null
);
create index if not exists auth_throttle_expiry on public.auth_throttle(expires_at);
alter table public.auth_throttle enable row level security;
revoke all on public.auth_throttle from public, anon, authenticated;
grant select, insert, update, delete on public.auth_throttle to service_role;

-- Count one hit in a fixed window (further hits never extend it) in a single
-- statement, so concurrent requests cannot slip under a limit.
create or replace function public.throttle_hit(p_key text, p_window_seconds integer)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare t auth_throttle;
begin
  if random() < 0.02 then
    delete from auth_throttle where key in (
      select key from auth_throttle where expires_at < now() limit 500 for update skip locked);
  end if;
  insert into auth_throttle as cur (key, hits, expires_at)
    values (p_key, 1, now() + make_interval(secs => p_window_seconds))
    on conflict (key) do update set
      hits = case when cur.expires_at <= now() then 1 else cur.hits + 1 end,
      expires_at = case when cur.expires_at <= now() then excluded.expires_at else cur.expires_at end
    returning * into t;
  return jsonb_build_object('hits', t.hits,
    'retry_after', greatest(1, ceil(extract(epoch from t.expires_at - now())))::integer);
end $$;
revoke execute on function public.throttle_hit from public, anon, authenticated;
grant execute on function public.throttle_hit to service_role;

-- Take back one hit, for work that was counted but did not happen.
create or replace function public.throttle_undo(p_key text)
returns void language sql set search_path = public, pg_temp as $$
  update auth_throttle set hits = greatest(hits - 1, 0) where key = p_key
$$;
revoke execute on function public.throttle_undo from public, anon, authenticated;
grant execute on function public.throttle_undo to service_role;

-- Same as phase one minus the "published" condition: people already enrolled
-- keep learning (and sitting exams, via record_attempt) after a course is
-- unpublished. start_order still refuses new enrolments.
-- 202612250003 installs a later version. Running this file again must not bring
-- this one back, so it is skipped once that migration's column exists.
do $guard$ begin
if exists(select from information_schema.columns
  where table_schema='public' and table_name='courses' and column_name='content_revision') then return; end if;
execute $def$
create or replace function public.record_progress(p_user uuid,p_course uuid,p_done text[],p_current uuid)
returns public.enrollments language plpgsql set search_path = public, pg_temp as $$
declare
  e enrollments; c courses; valid text[]; finished boolean;
begin
  select * into strict c from courses where id=p_course for share;
  select * into strict e from enrollments where user_id=p_user and course_id=p_course for update;
  select coalesce(array_agg(l.id::text),'{}') into valid
    from lessons l join course_sections s on s.id=l.section_id where s.course_id=p_course;
  if not (p_done <@ valid) or (p_current is not null and p_current::text<>all(valid)) then
    raise exception 'Lesson does not belong to this course';
  end if;
  e.completed_lessons := array(select distinct x from unnest(e.completed_lessons || p_done) x where x=any(valid));
  finished := cardinality(valid)>0 and cardinality(valid)=cardinality(e.completed_lessons);
  e.progress := coalesce(100*cardinality(e.completed_lessons)/nullif(cardinality(valid),0),0);
  if finished and c.has_certificate and not exists (
    select from assessments a where a.course_id=p_course and not exists (
      select from assessment_attempts t where t.assessment_id=a.id and t.user_id=p_user and t.passed
    )
  ) then
    insert into certificates(user_id,course_id,instructor_id,verification_code)
      values(p_user,p_course,c.instructor_id,'CERT-'||upper(gen_random_uuid()::text))
      on conflict(user_id,course_id) do nothing;
    select id into e.certificate_id from certificates where user_id=p_user and course_id=p_course;
  end if;
  update enrollments set completed_lessons=e.completed_lessons, progress=e.progress,
    status=(case when finished then 'completed' else 'active' end)::enrollment_status,
    current_lesson_id=coalesce(p_current,e.current_lesson_id),
    certificate_id=e.certificate_id,certificate_issued=e.certificate_id is not null
    where id=e.id returning * into e;
  return e;
end $$
$def$;
end $guard$;
revoke execute on function public.record_progress from public, anon, authenticated;
grant execute on function public.record_progress to service_role;

-- Course Studio receives short-lived signed links and sends them back on save.
-- Always store the permanent form, whichever path writes the lesson. Only links to
-- this course's folder on Supabase (or a local stack) are touched: exactly those
-- the function signs. Other query parameters and following punctuation stay.
create or replace function public.canonical_lesson_media() returns trigger language plpgsql
set search_path = public, pg_temp as $$
declare
  course text := (select course_id from course_sections where id = new.section_id);
  signed text := '(https://[a-z0-9]+\.supabase\.co|http://(?:127\.0\.0\.1|localhost|kong)(?::[0-9]+)?)'
    || '/storage/v1/object/sign/(course-media/' || course || '/[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+)'
    || '\?token=[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*=*'
    || '(?:&(?:amp;)?download(?:=(?:[A-Za-z0-9_%~+-]+(?:\.[A-Za-z0-9_%~+-]+)*)?)?(?![A-Za-z0-9_]))?';
  stored constant text := '\1/storage/v1/object/public/\2';
begin
  if signed is null then return new; end if;
  new.content := regexp_replace(new.content, signed, stored, 'g');
  new.video_url := regexp_replace(new.video_url, signed, stored, 'g');
  new.resource_url := regexp_replace(new.resource_url, signed, stored, 'g');
  return new;
end $$;
revoke execute on function public.canonical_lesson_media from public, anon, authenticated;
create or replace trigger canonical_lesson_media before insert or update of content, video_url, resource_url
  on public.lessons for each row execute function public.canonical_lesson_media();

commit;

notify pgrst, 'reload schema';
