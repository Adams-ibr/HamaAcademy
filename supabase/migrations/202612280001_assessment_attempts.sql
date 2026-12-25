begin;

-- The server keeps the clock of an assessment. An attempt is stored when it starts,
-- so closing the page neither restarts the time nor gives the attempt back.
--
--   open       started, not submitted; at most one for a learner and an assessment
--   submitted  has a score, or waits for review (needs_review) when it holds only essays
--   expired    not submitted in time: score 0, not passed, and counts as an attempt
--
-- An open attempt whose time is over counts as expired even before a row says so:
-- nothing runs on a schedule, and the next start or submission writes it down.
--
-- Safe to run again. If 202612250003 is ever run again, run this file after it: that
-- one installs an earlier record_progress, which lets essays block certificates.
--
-- DEPLOYMENT: apply before the new Edge Function, which calls start_attempt. The
-- previous one keeps working: it calls record_attempt without the new parameters.

-- Existing attempts were stored on submission, so the defaults describe them.
alter table assessment_attempts
  add column if not exists status text not null default 'submitted' check (status in ('open','submitted','expired')),
  add column if not exists started_at timestamptz,
  add column if not exists deadline timestamptz, -- null: no time limit
  add column if not exists needs_review boolean not null default false;
create unique index if not exists assessment_attempts_one_open on assessment_attempts(user_id,assessment_id)
  where status='open';

-- Allows a slow network 30 seconds. OPEN_GRACE_MS in assessments.ts must agree.
create or replace function public.expire_attempts(p_user uuid,p_assessment uuid)
returns void language sql set search_path = public, pg_temp as $$
  update assessment_attempts set status='expired',attempted_at=deadline
    where user_id=p_user and assessment_id=p_assessment and status='open'
      and deadline+interval '30 seconds'<now()
$$;

-- Returns the open attempt, or starts one. The lock on the enrollment makes two
-- devices that start together share one attempt.
create or replace function public.start_attempt(p_user uuid,p_assessment uuid)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare a assessments; t assessment_attempts;
begin
  select * into strict a from assessments where id=p_assessment;
  perform 1 from courses where id=a.course_id for share;
  perform 1 from enrollments where course_id=a.course_id and user_id=p_user for update;
  if not found then raise exception 'Enrollment required'; end if;
  perform expire_attempts(p_user,a.id);
  select * into t from assessment_attempts where assessment_id=a.id and user_id=p_user and status='open';
  if not found then
    if (select count(*) from assessment_attempts where assessment_id=a.id and user_id=p_user)>=a.retake_limit then
      raise exception 'Attempt limit reached' using errcode='PT409',detail='attempts_used';
    end if;
    insert into assessment_attempts(user_id,assessment_id,status,started_at,deadline)
      values(p_user,a.id,'open',now(),case when a.time_limit>0 then now()+a.time_limit*interval '1 minute' end)
      returning * into t;
  end if;
  return jsonb_build_object('id',t.id,'started_at',t.started_at,'deadline',t.deadline,
    -- greatest() skips nulls, which would turn "no time limit" into "no time left".
    'remaining',case when t.deadline is not null then greatest(0,ceil(extract(epoch from t.deadline-now())))::int end);
end $$;

-- p_attempt names the attempt being submitted. Sending the same one again returns what
-- was stored, so a lost reply costs nothing. Without it (older clients) the open attempt
-- is submitted, or else a new one is stored as before, unless p_start_required.
drop function if exists public.record_attempt(uuid,uuid,jsonb,int);
create or replace function public.record_attempt(p_user uuid,p_assessment uuid,p_answers jsonb,p_score int,
  p_attempt uuid default null,p_review boolean default false,p_start_required boolean default false)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  a assessments; t assessment_attempts; e enrollments;
begin
  select * into strict a from assessments where id=p_assessment;
  perform 1 from courses where id=a.course_id for share;
  select * into e from enrollments where course_id=a.course_id and user_id=p_user for update;
  if not found then raise exception 'Enrollment required'; end if;
  perform expire_attempts(p_user,a.id);
  if p_attempt is null then
    select * into t from assessment_attempts where assessment_id=a.id and user_id=p_user and status='open';
  else
    select * into t from assessment_attempts where id=p_attempt and assessment_id=a.id and user_id=p_user;
    if not found then raise exception 'Attempt not found' using errcode='PT409',detail='attempt_not_started'; end if;
  end if;
  if t.status='expired' then
    -- Late answers are kept for a person to look at. They are not scored.
    update assessment_attempts set answers=p_answers where id=t.id and answers='{}';
    return jsonb_build_object('expired',true);
  end if;
  if t.id is null then
    if p_start_required then
      raise exception 'Attempt not started' using errcode='PT409',detail='attempt_not_started';
    end if;
    if (select count(*) from assessment_attempts where assessment_id=a.id and user_id=p_user)>=a.retake_limit then
      raise exception 'Attempt limit reached' using errcode='PT409',detail='attempts_used';
    end if;
    insert into assessment_attempts(user_id,assessment_id) values(p_user,a.id) returning * into t;
    t.status := 'open';
  end if;
  if t.status='open' then
    update assessment_attempts set status='submitted',score=p_score,answers=p_answers,needs_review=p_review,
      passed=p_score>=a.passing_score and not p_review,attempted_at=now() where id=t.id returning * into t;
    e := record_progress(p_user,a.course_id,'{}',null);
  end if;
  return jsonb_build_object('id',t.id,'attempted_at',t.attempted_at,'passed',t.passed,'certificate_id',e.certificate_id,
    'score',t.score,'answers',t.answers,'needs_review',t.needs_review,
    -- Correct answers stay hidden while another try is possible.
    'can_retry',exists(select from assessment_attempts where assessment_id=a.id and user_id=p_user and status='open')
      or (select count(*) from assessment_attempts where assessment_id=a.id and user_id=p_user)<a.retake_limit);
end $$;

-- As in 202612250003, except that essays waiting for review do not hold back the
-- certificate: nobody can mark them yet.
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
  -- Completion is permanent: lessons added afterwards neither reopen the course
  -- nor block its certificate, which still needs every assessment passed.
  finished := finished or e.status='completed';
  if e.status<>'completed' then
    e.progress := coalesce(100*cardinality(e.completed_lessons)/nullif(cardinality(valid),0),0);
  end if;
  if finished and c.has_certificate and not exists (
    select from assessments a where a.course_id=p_course and not exists (
      select from assessment_attempts t where t.assessment_id=a.id and t.user_id=p_user and (t.passed or t.needs_review)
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
end $$;

revoke execute on function expire_attempts,start_attempt,record_attempt,record_progress from public,anon,authenticated;
grant execute on function expire_attempts,start_attempt,record_attempt,record_progress to service_role;
commit;

notify pgrst, 'reload schema';
