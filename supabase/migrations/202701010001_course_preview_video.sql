begin;

-- Course preview video: a 16:9 trailer that plays before enrolment.
alter table public.courses add column if not exists preview_video text;

-- Store the permanent course-media path when the editor sends a signed upload
-- link back, so the preview remains playable after the signed URL expires.
create or replace function public.canonical_course_preview() returns trigger language plpgsql
set search_path = public, pg_temp as $$
declare
  signed text := '(https://[a-z0-9]+\.supabase\.co|http://(?:127\.0\.0\.1|localhost|kong)(?::[0-9]+)?)'
    || '/storage/v1/object/sign/(course-media/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+)'
    || '\?token=[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*=*'
    || '(?:&(?:amp;)?download(?:=(?:[A-Za-z0-9_%~+-]+(?:\.[A-Za-z0-9_%~+-]+)*)?)?(?![A-Za-z0-9_]))?';
  stored constant text := '\1/storage/v1/object/public/\2';
begin
  if new.preview_video is null then return new; end if;
  new.preview_video := regexp_replace(new.preview_video, signed, stored, 'g');
  return new;
end $$;
revoke execute on function public.canonical_course_preview() from public, anon, authenticated;
drop trigger if exists canonical_course_preview on public.courses;
create trigger canonical_course_preview before insert or update of preview_video
  on public.courses for each row execute function public.canonical_course_preview();

-- Same as 202612250006 with preview_video carried through save_curriculum.
create or replace function public.save_curriculum(p_id uuid, p_actor uuid, p_patch jsonb, p_body jsonb)
returns void language plpgsql set search_path = public, pg_temp as $$
declare
  c courses; actor profiles; stored course_status;
  s jsonb; l jsonb; a jsonb; q jsonb;
  sid uuid; lid uuid; aid uuid; qid uuid;
  sections uuid[] := '{}'; lessons_kept uuid[] := '{}';
  exams uuid[] := '{}'; questions uuid[] := '{}';
  pos integer; digest text := md5(p_patch::text||(p_body-'revision')::text);
begin
  select * into strict c from courses where id = p_id for update;
  select * into actor from profiles where id=p_actor and is_active and
    (role='admin' or (role='instructor' and id=c.instructor_id));
  if not found then raise exception 'Course author required'; end if;
  -- PT409 reaches the client as HTTP 409. No revision (older clients): no check.
  if (p_body->>'revision')::integer<>c.content_revision then
    -- The same save again, because its response was lost: already stored.
    if (p_body->>'revision')::integer=c.content_revision-1 and c.last_save=c.content_revision||':'||digest then
      return;
    end if;
    raise exception 'Stale course revision' using errcode='PT409';
  end if;
  stored := c.status;
  c := jsonb_populate_record(c, p_patch);
  -- Only admins publish, and what an admin published or approved stays that way
  -- whatever an author's editor sends. Same rule as authorCourseStatus in rules.ts.
  if actor.role<>'admin' or not coalesce((p_patch->>'actor_is_admin')::boolean,true) then
    c.status := case when stored in ('published','approved') then stored
      when c.status in ('published','approved') then 'pending' else c.status end;
  end if;
  update courses set title=c.title, subtitle=c.subtitle, description=c.description,
    long_description=c.long_description, category_id=c.category_id, level=c.level,
    language=c.language, thumbnail=c.thumbnail, preview_video=c.preview_video, price=c.price, discount_price=c.discount_price,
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

revoke execute on function public.save_curriculum(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_curriculum(uuid,uuid,jsonb,jsonb) to service_role;

commit;

notify pgrst, 'reload schema';
