begin;

-- Keep financial and audit records when an account is closed. An account with
-- no orders is deleted as before. An account with any order (including a free
-- or unpaid order) is retained as an inactive anonymised profile, so orders,
-- order_items, refund and dispute data survive, while private non-financial
-- rows and personal profile fields are removed.
--
-- Course owners are still refused first, and the last active admin is refused
-- by keep_an_active_admin when the profile update runs. Safe to run again.

create or replace function public.close_account(p_user uuid)
returns text language plpgsql set search_path = public, pg_temp as $$
declare
  profile_row public.profiles;
begin
  select * into profile_row from public.profiles where id = p_user for update;
  if not found then return 'missing'; end if;

  if exists(select 1 from public.courses where instructor_id = p_user) then
    raise exception 'update or delete on table "profiles" violates foreign key constraint "courses_instructor_id_fkey" on table "courses"'
      using errcode = '23503';
  end if;

  if exists(select 1 from public.orders where user_id = p_user) then
    update public.profiles set
      name = 'Deleted user',
      email = 'deleted-' || p_user || '@deleted.hamaacademy.invalid',
      role = 'student'::public.app_role,
      avatar = null,
      title = null,
      bio = null,
      skills = '{}'::text[],
      headline = null,
      website = null,
      password_hash = '',
      is_active = false,
      email_confirmed = false,
      confirmation_token_hash = null,
      confirmation_token_expires_at = null,
      pending_email = null,
      reset_token_hash = null,
      reset_token_expires_at = null,
      last_sign_in_at = null
    where id = p_user;

    delete from public.enrollments where user_id = p_user;
    delete from public.certificates where user_id = p_user;
    delete from public.cart_items where user_id = p_user;
    delete from public.wishlist where user_id = p_user;
    delete from public.reviews where user_id = p_user;
    delete from public.assessment_attempts where user_id = p_user;
    delete from public.submissions where user_id = p_user;
    delete from public.notifications where user_id = p_user;
    delete from public.user_preferences where user_id = p_user;
    delete from public.messages where from_id = p_user or to_id = p_user;
    delete from public.conversation_participants where user_id = p_user;
    delete from public.discussions where author_id = p_user;
    delete from public.discussion_answers where author_id = p_user;
    delete from public.user_sessions where user_id = p_user;
    return 'anonymized';
  end if;

  delete from public.profiles where id = p_user;
  return 'deleted';
end $$;

revoke execute on function public.close_account(uuid) from public, anon, authenticated;
grant execute on function public.close_account(uuid) to service_role;

commit;

notify pgrst, 'reload schema';
