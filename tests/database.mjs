// A fresh database with the real schema and migrations, plus sample accounts.
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

export const EARLIER = ['schema.sql', 'supabase/migrations/202612220001_phase_one.sql',
  'supabase/migrations/202612220002_learning.sql', 'supabase/migrations/202612240001_edge_access.sql',
  'supabase/migrations/202612250001_roles_and_accounts.sql']
export const LATER = ['supabase/migrations/202612250002_order_integrity.sql',
  'supabase/migrations/202612250003_curriculum_revision.sql', 'supabase/migrations/202612250004_avatars_bucket.sql',
  'supabase/migrations/202612250005_catalog_counters.sql', 'supabase/migrations/202612250006_author_status_in_save.sql',
  'supabase/migrations/202612260001_refund_events.sql',
  'supabase/migrations/202612260002_admin_guard_and_forum.sql',
  'supabase/migrations/202612270001_legacy_refund_failures.sql',
  'supabase/migrations/202612270002_course_owner_role.sql',
  'supabase/migrations/202612280001_assessment_attempts.sql', 'supabase/migrations/202612280002_effective_price.sql',
  'supabase/migrations/202612290001_brand_color.sql',
  'supabase/migrations/202612290002_account_retention.sql',
  'supabase/migrations/202612290003_case_insensitive_email.sql',
  'supabase/migrations/202701010001_course_preview_video.sql', 'supabase/migrations/202701010002_course_media_bucket.sql', 'supabase/migrations/202701010003_family.sql', 'supabase/migrations/202701020001_course_thumbnail_bucket.sql']

export async function openDatabase(t, files = [...EARLIER, ...LATER]) {
  const db = new PGlite({ extensions: { pgcrypto } })
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create function auth.uid() returns uuid language sql as 'select null::uuid';
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    insert into storage.buckets(id, public) values ('course-media', true);
    alter default privileges grant all on tables to anon, authenticated;
    alter default privileges grant execute on functions to anon, authenticated;
  `)
  const apply = async (list) => { for (const file of list) await db.exec(await readFile(file, 'utf8')) }
  await apply(files)
  const all = async (sql, params = []) => (await db.query(sql, params)).rows
  const one = async (sql, params) => (await all(sql, params))[0]
  const profile = async (role = 'student') =>
    (await one('insert into profiles(name,email,role) values($1,gen_random_uuid(),$1::text::app_role) returning id', [role])).id
  const author = await profile('instructor')
  const { id: category } = await one("insert into categories(name,slug) values('Cat','cat') returning id")
  const course = async (price = 100) => (await one(`insert into courses(title,slug,instructor_id,category_id,status,price)
    values('Course',gen_random_uuid(),$1,$2,'published',$3) returning id`, [author, category, price])).id
  return { db, all, one, apply, profile, course, author, category }
}
