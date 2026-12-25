begin;

-- The price a learner pays, so that the catalogue can filter and sort by it while it
-- loads page by page. The database keeps it current. Safe to run again.
--
-- DEPLOYMENT: apply before the new Edge Function. Adding the column rewrites the
-- courses table, which blocks it for a moment.
alter table courses add column if not exists effective_price numeric(10,2)
  generated always as (coalesce(discount_price,price)) stored;

commit;

notify pgrst, 'reload schema';
