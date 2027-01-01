begin;

-- Make email lookups case-insensitive without risking existing duplicate case
-- variants. If two profiles already differ only by case, leave both untouched,
-- skip the unique lower(email) index, and let an operator resolve them first.
-- Safe to run again.
do $$
declare dup integer;
begin
  select count(*) into dup from (
    select lower(email) from public.profiles group by lower(email) having count(*) > 1
  ) d;
  if dup = 0 then
    update public.profiles set email = lower(email) where email <> lower(email);
    execute 'create unique index if not exists profiles_email_lower_idx on public.profiles (lower(email))';
  else
    raise notice 'Skipped case-insensitive email normalisation: % duplicate address(es) differ only by case; resolve them and rerun.', dup;
  end if;
end $$;

commit;

notify pgrst, 'reload schema';
