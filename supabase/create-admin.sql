-- Promote an existing account to admin.
-- Never put a real password in this file.

-- 1) Register the account in the app (/register) with a strong, unique password,
--    then confirm it from the emailed link.

-- 2) Replace <ADMIN_EMAIL> with that address in lower case, then run this in the
--    Supabase SQL editor. No row returned means no account has that address.
update public.profiles
set role = 'admin', name = 'Hama Admin',
    title = 'Platform Administrator', bio = 'Platform operations and content review.'
where email = '<ADMIN_EMAIL>'
returning id, email, role, name;
