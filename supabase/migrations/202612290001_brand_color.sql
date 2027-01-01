begin;

-- Move existing installs from the old brand blue to the current brand green.
-- Idempotent: only the old value is changed, and the column default matches schema.sql.
alter table public.platform_settings
  alter column primary_color set default '#007A4E';

update public.platform_settings
  set primary_color = '#007A4E'
  where primary_color = '#1B4E9B';

commit;

notify pgrst, 'reload schema';
