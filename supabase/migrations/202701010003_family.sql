begin;
alter table public.profiles add column if not exists age_group text check(age_group in ('adult','child')),
  add column if not exists guardian_proof text, add column if not exists last_activity timestamptz;
create table if not exists public.guardian_permissions(
  proof text primary key, guardian_email text not null, verified_by text not null,
  approved_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '48 hours',
  notice text not null default 'learning-v1', learner uuid unique references public.profiles on delete cascade,
  withdrawn_at timestamptz
);
alter table public.guardian_permissions enable row level security;
revoke all on public.guardian_permissions from public,anon,authenticated;
-- Only a database operator can attest a completed check. No ID or recording is stored.
create or replace function public.confirm_guardian(address text, staff text, authority_checked boolean, consent_given boolean)
returns text language plpgsql set search_path=public,pg_temp as $$
declare code text := replace(gen_random_uuid()::text,'-','');
begin
  if authority_checked is not true or consent_given is not true or nullif(trim(staff),'') is null
    or address is null or trim(address) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  then raise exception 'Complete verification and consent first'; end if;
  insert into guardian_permissions(proof,guardian_email,verified_by)
    values(encode(sha256(convert_to(code,'UTF8')),'hex'),lower(trim(address)),trim(staff));
  return code;
end $$;
revoke all on function public.confirm_guardian from public,anon,authenticated,service_role;

create or replace function public.bind_guardian() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.age_group='child' and (tg_op='INSERT' or old.age_group is distinct from 'child') then
    if new.role <> 'student' then raise exception 'Student account required'; end if;
    update guardian_permissions set learner=new.id where proof=new.guardian_proof
      and guardian_email=lower(new.email) and expires_at>clock_timestamp()
      and learner is null and withdrawn_at is null and notice='learning-v1';
    if not found then raise exception 'Invalid guardian approval' using errcode='P7010'; end if;
  elsif tg_op='UPDATE' and old.age_group='child' and not new.is_active and new.email='deleted-'||new.id||'@deleted.hamaacademy.invalid' then
    delete from guardian_permissions where learner=new.id;
  elsif tg_op='UPDATE' and old.age_group='child' and new.is_active and not exists
    (select from guardian_permissions where learner=new.id and withdrawn_at is null) then
    raise exception 'Guardian approval withdrawn';
  elsif tg_op='UPDATE' and old.age_group='child' and (new.age_group is distinct from 'child'
      or new.email<>old.email or new.guardian_proof is distinct from old.guardian_proof
      or new.role<>'student') and new.is_active then
    raise exception 'Guardian review required';
  end if;
  return new;
end $$;
revoke all on function public.bind_guardian from public,anon,authenticated;
create or replace trigger bind_guardian after insert or update on public.profiles for each row execute function public.bind_guardian();
create or replace function public.withdraw_guardian(learner_id uuid) returns void language plpgsql set search_path=public,pg_temp as $$
begin
  update profiles set is_active=false where id=learner_id and age_group='child';
  if not found then raise exception 'Child account required'; end if;
  update guardian_permissions set withdrawn_at=now() where learner=learner_id;
  delete from user_sessions where user_id=learner_id;
end $$;
revoke all on function public.withdraw_guardian from public,anon,authenticated,service_role;

-- Record activity even when a session is later removed.
alter table public.profiles add column if not exists retention_warned_at timestamptz;
create or replace function public.note_activity() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update profiles set last_activity=greatest(last_activity,new.last_seen_at), retention_warned_at=null
    where id=new.user_id and (last_activity is null or last_activity<new.last_seen_at);
  return new;
end $$;
create or replace trigger note_activity after insert or update of last_seen_at on public.user_sessions
for each row execute function public.note_activity();

create or replace function public.run_family_retention() returns void language plpgsql set search_path=public,pg_temp as $$
declare candidate uuid;
begin
  delete from guardian_permissions where learner is null and expires_at<=now();
  -- Completed charges are held pending accounting and entitlement review.
  delete from orders o where status='failed' and payment_reference is null and refund_status is null
    and disputes='{}' and created_at<now()-interval '3 months'
    and not exists(select from enrollments where order_id=o.id);
  for candidate in select p.id from profiles p where p.role='student'
    and p.retention_warned_at<=now()-interval '14 days'
    and greatest(p.joined_at,p.last_sign_in_at,p.last_activity)<least(now()-interval '3 months',p.retention_warned_at)
    and not exists(select from user_sessions where user_id=p.id and last_seen_at>=least(now()-interval '3 months',p.retention_warned_at))
    and not exists(select from orders where user_id=p.id)
    and not exists(select from certificates where user_id=p.id)
    and not exists(select from enrollments where user_id=p.id)
    for update skip locked
  loop
    perform close_account(candidate);
  end loop;
end $$;
revoke all on function public.run_family_retention from public,anon,authenticated,service_role;
commit;
