-- LOCAL DEVELOPMENT SEED ONLY. `supabase db reset` loads this file; it is
-- never pushed to the hosted project.
--
-- Beaches below are clearly-marked test entries, not real survey segments.
-- Real beaches and species come from migration
-- 20261215000007_reference_beaches_species.sql (draft lists for Wildcare
-- review; see data/reference/SOURCES.md).

insert into public.beaches (name, coasst_code, town, ownership, refuge, center_lat, center_lng, length_m, notes)
values
  ('TEST Beach North', 'TEST-N', 'Test Town', 'public', null, 41.47, -71.45, 1200, 'Development data only'),
  ('TEST Beach Refuge', 'TEST-R', 'Test Town', 'public', 'Test Refuge', 41.49, -71.25, 1500, 'Development data only'),
  ('TEST Beach Private', 'TEST-P', 'Test Town', 'private', null, 41.37, -71.62, 800, 'Development data only')
on conflict (name) do nothing;
