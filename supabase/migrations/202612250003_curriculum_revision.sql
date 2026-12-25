begin;

-- Refuse saves from a stale editor, keep FAQ and assessment order, and keep
-- completed learners completed. Safe to run again, but then run 202612250006
-- again too: it installs the later save_curriculum.

alter table courses add column if not exists content_revision integer not null default 0,
  -- "revision:hash" of the last curriculum save, to recognise a repeated request.
  add column if not exists last_save text;

-- Counts every write to a field the course editor also saves. save_curriculum
-- updates all of them in one statement, so each save adds exactly one. Rating
-- and counter updates do not count.
create or replace function bump_content_revision() returns trigger language plpgsql
set search_path=public,pg_temp as $$
begin
  new.content_revision := old.content_revision+1;
  return new;
end $$;
drop trigger if exists bump_content_revision on courses;
create trigger bump_content_revision before update of title,subtitle,description,long_description,
  category_id,level,language,thumbnail,price,discount_price,has_certificate,status on courses
  for each row execute function bump_content_revision();

-- Existing rows have no recorded order. Number them once, in stored order, which
-- is what unordered reads return today; a second run must not renumber.
do $$
declare t text;
begin
  foreach t in array array['course_faqs','assessments'] loop
    if not exists(select from information_schema.columns
      where table_schema='public' and table_name=t and column_name='position') then
      execute format('alter table public.%I add column position integer not null default 0',t);
      execute format('update public.%1$I r set position=n.i from (select id,
        row_number() over(partition by course_id order by ctid)-1 as i from public.%1$I) n where n.id=r.id',t);
    end if;
  end loop;
end $$;

create or replace function public.save_curriculum(p_id uuid, p_actor uuid, p_patch jsonb, p_body jsonb)
returns void language plpgsql set search_path = public, pg_temp as $$
declare
  c courses;
  s jsonb; l jsonb; a jsonb; q jsonb;
  sid uuid; lid uuid; aid uuid; qid uuid;
  sections uuid[] := '{}'; lessons_kept uuid[] := '{}';
  exams uuid[] := '{}'; questions uuid[] := '{}';
  pos integer; digest text := md5(p_patch::text||(p_body-'revision')::text);
begin
  select * into strict c from courses where id = p_id for update;
  if not exists (select 1 from profiles where id=p_actor and is_active and
    (role='admin' or (role='instructor' and id=c.instructor_id))) then
    raise exception 'Course author required';
  end if;
  -- PT409 reaches the client as HTTP 409. No revision (older clients): no check.
  if (p_body->>'revision')::integer<>c.content_revision then
    -- The same save again, because its response was lost: already stored.
    if (p_body->>'revision')::integer=c.content_revision-1 and c.last_save=c.content_revision||':'||digest then
      return;
    end if;
    raise exception 'Stale course revision' using errcode='PT409';
  end if;
  c := jsonb_populate_record(c, p_patch);
  update courses set title=c.title, subtitle=c.subtitle, description=c.description,
    long_description=c.long_description, category_id=c.category_id, level=c.level,
    language=c.language, thumbnail=c.thumbnail, price=c.price, discount_price=c.discount_price,
    has_certificate=c.has_certificate, status=c.status, duration=c.duration, last_updated=now(),
    last_save=(c.content_revision+1)||':'||digest -- the trigger adds the one
    where id=p_id;

  for s in select * from jsonb_array_elements(p_body->'sections') loop
    sid := (s->>'id')::uuid;
    if sid=any(sections) or jsonb_typeof(s->'lessons') is distinct from 'array' then
      raise exception 'Invalid section';
    end if;
    insert into course_sections(id,course_id,title,position)
      values(sid,p_id,s->>'title',cardinality(sections))
      on conflict(id) do update set title=excluded.title, position=excluded.position
      where course_sections.course_id=p_id;
    if not found then raise exception 'Invalid section owner'; end if;
    sections := array_append(sections,sid);
    pos := 0;
    for l in select * from jsonb_array_elements(s->'lessons') loop
      lid := (l->>'id')::uuid;
      if lid=any(lessons_kept) then raise exception 'Duplicate lesson'; end if;
      insert into lessons(id,section_id,title,type,duration,content,video_url,resource_url,position)
        values(lid,sid,l->>'title',(l->>'type')::lesson_type,(l->>'duration')::integer,
          coalesce(l->>'content',''),l->>'videoUrl',l->>'resourceUrl',pos)
        on conflict(id) do update set section_id=sid,title=excluded.title,type=excluded.type,
          duration=excluded.duration,content=excluded.content,video_url=excluded.video_url,
          resource_url=excluded.resource_url,position=excluded.position
        where exists(select from course_sections where id=lessons.section_id and course_id=p_id);
      if not found then raise exception 'Invalid lesson owner'; end if;
      lessons_kept := array_append(lessons_kept,lid);
      pos := pos+1;
    end loop;
  end loop;
  delete from lessons where section_id in (select id from course_sections where course_id=p_id)
    and id<>all(lessons_kept);
  delete from course_sections where course_id=p_id and id<>all(sections);
  -- Reconcile stored progress if lessons were added or explicitly removed.
  -- A learner who completed the course stays completed when lessons are added.
  -- Previously issued certificates remain historical records.
  with refreshed as (
    select id, array(select distinct x from unnest(completed_lessons) x
      where x=any(lessons_kept::text[])) as done
    from enrollments where course_id=p_id
  )
  update enrollments e set completed_lessons=r.done,
    progress=case when e.status='completed' then e.progress
      else coalesce(100*cardinality(r.done)/nullif(cardinality(lessons_kept),0),0) end,
    status=(case when e.status='completed' or cardinality(r.done)>0 and cardinality(r.done)=cardinality(lessons_kept)
      then 'completed' else 'active' end)::enrollment_status
    from refreshed r where e.id=r.id;

  for a in select * from jsonb_array_elements(p_body->'assessments') loop
    aid := (a->>'id')::uuid;
    if aid=any(exams) or jsonb_typeof(a->'questions') is distinct from 'array' then
      raise exception 'Invalid assessment';
    end if;
    insert into assessments(id,course_id,title,description,time_limit,passing_score,retake_limit,position)
      values(aid,p_id,a->>'title',coalesce(a->>'description',''),(a->>'timeLimit')::int,
        (a->>'passingScore')::int,(a->>'retakeLimit')::int,cardinality(exams))
      on conflict(id) do update set title=excluded.title,description=excluded.description,
        time_limit=excluded.time_limit,passing_score=excluded.passing_score,retake_limit=excluded.retake_limit,
        position=excluded.position
      where assessments.course_id=p_id;
    if not found then raise exception 'Invalid assessment owner'; end if;
    exams := array_append(exams,aid);
    pos := 0;
    for q in select * from jsonb_array_elements(a->'questions') loop
      qid := (q->>'id')::uuid;
      if qid=any(questions) then raise exception 'Duplicate question'; end if;
      insert into assessment_questions(id,assessment_id,type,question,options,answer,explanation,position)
        values(qid,aid,(q->>'type')::question_type,q->>'question',
          array(select jsonb_array_elements_text(q->'options')),q->>'answer',q->>'explanation',pos)
        on conflict(id) do update set type=excluded.type,question=excluded.question,
          options=excluded.options,answer=excluded.answer,explanation=excluded.explanation,position=excluded.position
        where assessment_questions.assessment_id=aid;
      if not found then raise exception 'Invalid question owner'; end if;
      questions := array_append(questions,qid);
      pos := pos+1;
    end loop;
    delete from assessment_questions where assessment_id=aid and id<>all(questions);
  end loop;
  delete from assessments where course_id=p_id and id<>all(exams);
  delete from course_objectives where course_id=p_id;
  insert into course_objectives(course_id,text,position)
    select p_id,value,ordinality-1 from jsonb_array_elements_text(p_body->'objectives') with ordinality;
  delete from course_requirements where course_id=p_id;
  insert into course_requirements(course_id,text,position)
    select p_id,value,ordinality-1 from jsonb_array_elements_text(p_body->'requirements') with ordinality;
  delete from course_faqs where course_id=p_id;
  insert into course_faqs(course_id,question,answer,position)
    select p_id,value->>'q',value->>'a',ordinality-1 from jsonb_array_elements(p_body->'faqs') with ordinality;
end $$;

-- Any course status is accepted, as in 202612250001: enrolled learners keep
-- their course after it is unpublished. This file runs later, so it must agree.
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
end $$;

revoke execute on function save_curriculum,record_progress,bump_content_revision from public,anon,authenticated;
grant execute on function save_curriculum,record_progress to service_role;
commit;

notify pgrst, 'reload schema';
