begin;

-- All application sessions are checked by the Edge Function, not auth.uid().
revoke all on public.lessons, public.assessments, public.assessment_questions,
  public.assessment_attempts, public.enrollments, public.certificates, public.orders,
  public.order_items, public.profiles, public.user_sessions, public.courses
  from anon, authenticated;
grant select on public.courses to anon, authenticated;
drop policy if exists "Lessons read" on public.lessons;
drop policy if exists "Own courses manage" on public.courses;
update storage.buckets set public = false where id = 'course-media';

alter table courses add constraint nonnegative_prices
  check (price >= 0 and (discount_price is null or discount_price between 0 and price)) not valid;

-- Keep historical attempts even if an author tries to remove an assessment.
alter table assessment_attempts drop constraint assessment_attempts_assessment_id_fkey,
  add constraint assessment_attempts_assessment_id_fkey foreign key (assessment_id)
  references assessments(id) on delete restrict;

create function public.save_curriculum(p_id uuid, p_actor uuid, p_patch jsonb, p_body jsonb)
returns void language plpgsql set search_path = public, pg_temp as $$
declare
  c courses;
  s jsonb; l jsonb; a jsonb; q jsonb;
  sid uuid; lid uuid; aid uuid; qid uuid;
  sections uuid[] := '{}'; lessons_kept uuid[] := '{}';
  exams uuid[] := '{}'; questions uuid[] := '{}';
  pos integer;
begin
  select * into strict c from courses where id = p_id for update;
  if not exists (select 1 from profiles where id=p_actor and is_active and
    (role='admin' or (role='instructor' and id=c.instructor_id))) then
    raise exception 'Course author required';
  end if;
  c := jsonb_populate_record(c, p_patch);
  update courses set title=c.title, subtitle=c.subtitle, description=c.description,
    long_description=c.long_description, category_id=c.category_id, level=c.level,
    language=c.language, thumbnail=c.thumbnail, price=c.price, discount_price=c.discount_price,
    has_certificate=c.has_certificate, status=c.status, duration=c.duration, last_updated=now()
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
  -- Previously issued certificates remain historical records.
  with refreshed as (
    select id, array(select distinct x from unnest(completed_lessons) x
      where x=any(lessons_kept::text[])) as done
    from enrollments where course_id=p_id
  )
  update enrollments e set completed_lessons=r.done,
    progress=coalesce(100*cardinality(r.done)/nullif(cardinality(lessons_kept),0),0),
    status=(case when cardinality(r.done)>0 and cardinality(r.done)=cardinality(lessons_kept)
      then 'completed' else 'active' end)::enrollment_status
    from refreshed r where e.id=r.id;

  for a in select * from jsonb_array_elements(p_body->'assessments') loop
    aid := (a->>'id')::uuid;
    if aid=any(exams) or jsonb_typeof(a->'questions') is distinct from 'array' then
      raise exception 'Invalid assessment';
    end if;
    insert into assessments(id,course_id,title,description,time_limit,passing_score,retake_limit)
      values(aid,p_id,a->>'title',coalesce(a->>'description',''),(a->>'timeLimit')::int,
        (a->>'passingScore')::int,(a->>'retakeLimit')::int)
      on conflict(id) do update set title=excluded.title,description=excluded.description,
        time_limit=excluded.time_limit,passing_score=excluded.passing_score,retake_limit=excluded.retake_limit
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
  insert into course_faqs(course_id,question,answer)
    select p_id,value->>'q',value->>'a' from jsonb_array_elements(p_body->'faqs');
end $$;

create function public.record_progress(p_user uuid,p_course uuid,p_done text[],p_current uuid)
returns public.enrollments language plpgsql set search_path = public, pg_temp as $$
declare
  e enrollments; c courses; valid text[]; finished boolean;
begin
  select * into strict c from courses where id=p_course and status='published' for share;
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
end $$;

create function public.record_attempt(p_user uuid,p_assessment uuid,p_answers jsonb,p_score int)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  a assessments; t assessment_attempts; e enrollments;
begin
  select * into strict a from assessments where id=p_assessment;
  perform 1 from courses where id=a.course_id for share;
  perform 1 from enrollments where course_id=a.course_id and user_id=p_user for update;
  if not found then raise exception 'Enrollment required'; end if;
  if (select count(*) from assessment_attempts where assessment_id=a.id and user_id=p_user)>=a.retake_limit
    then raise exception 'Attempt limit reached'; end if;
  insert into assessment_attempts(user_id,assessment_id,score,answers,passed)
    values(p_user,a.id,p_score,p_answers,p_score>=a.passing_score) returning * into t;
  e := record_progress(p_user,a.course_id,'{}',null);
  return jsonb_build_object('id',t.id,'attempted_at',t.attempted_at,'passed',t.passed,'certificate_id',e.certificate_id);
end $$;

-- Lock the order so concurrent payment callbacks cannot duplicate fulfillment.
create function public.fulfill_order(p_order uuid,p_reference text,p_kobo bigint)
returns void language plpgsql set search_path = public, pg_temp as $$
declare o orders;
begin
  select * into strict o from orders where id=p_order for update;
  if o.payment_reference is distinct from p_reference or o.total*100 is distinct from p_kobo
    or (o.total>0 and p_reference is null) or o.total<0
    or o.total is distinct from (select sum(price) from order_items where order_id=o.id) then
    raise exception 'Order mismatch';
  end if;
  if o.status='completed' then return; end if;
  if o.status<>'pending' then raise exception 'Order is not pending'; end if;
  insert into enrollments(user_id,course_id,price_paid)
    select o.user_id,course_id,price from order_items where order_id=o.id
    on conflict(user_id,course_id) do nothing;
  update orders set status='completed' where id=o.id;
end $$;

create function public.start_order(p_user uuid,p_courses uuid[],p_reference text)
returns public.orders language plpgsql set search_path = public, pg_temp as $$
declare o orders; amount numeric;
begin
  perform 1 from courses where id=any(p_courses) order by id for share;
  select sum(coalesce(discount_price,price)) into amount from courses
    where id=any(p_courses) and status='published' and coalesce(discount_price,price)>=0
    having count(*)=cardinality(p_courses);
  if amount is null or (amount>0 and p_reference is null) then raise exception 'Invalid course selection or payment required'; end if;
  if exists(select from enrollments where user_id=p_user and course_id=any(p_courses)) then
    raise exception 'Already enrolled in one or more courses';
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

create function public.invalidate_credentials() returns trigger language plpgsql
set search_path = public, pg_temp as $$
begin
  if old.password_hash is distinct from new.password_hash or not new.is_active then
    update user_sessions set is_revoked=true where user_id=new.id and not is_revoked;
    new.reset_token_hash := null;
    new.reset_token_expires_at := null;
  end if;
  return new;
end $$;
create trigger invalidate_credentials before update of password_hash,is_active on profiles
  for each row execute function invalidate_credentials();

revoke execute on function save_curriculum,record_progress,record_attempt,start_order,fulfill_order,invalidate_credentials
  from public,anon,authenticated;
grant execute on function save_curriculum,record_progress,record_attempt,start_order,fulfill_order to service_role;
commit;
