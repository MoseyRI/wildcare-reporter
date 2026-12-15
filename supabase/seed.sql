-- LOCAL DEVELOPMENT SEED ONLY. `supabase db reset` loads this file; it is
-- never pushed to the hosted project.
--
-- Beaches below are clearly-marked test entries, not real survey segments.
-- The species rows are a starter list for development. Wildcare approves
-- the real species list (spec: "Wildcare approves the final list") and
-- admins load it through the dashboard or a reviewed data migration.

insert into public.beaches (name, coasst_code, town, ownership, refuge, center_lat, center_lng, length_m, notes)
values
  ('TEST Beach North', 'TEST-N', 'Test Town', 'public', null, 41.47, -71.45, 1200, 'Development data only'),
  ('TEST Beach Refuge', 'TEST-R', 'Test Town', 'public', 'Test Refuge', 41.49, -71.25, 1500, 'Development data only'),
  ('TEST Beach Private', 'TEST-P', 'Test Town', 'private', null, 41.37, -71.62, 800, 'Development data only')
on conflict (name) do nothing;

insert into public.species (common_name, scientific_name, alpha_code, family, foot_type, is_group, sort_order, alt_names)
values
  ('Gull, unknown species',       null,                       null,   'Laridae',          'webbed',      true,  10, '{}'),
  ('Tern, unknown species',       null,                       null,   'Laridae',          'webbed',      true,  11, '{}'),
  ('Cormorant, unknown species',  null,                       null,   'Phalacrocoracidae','totipalmate', true,  12, '{}'),
  ('Duck, unknown species',       null,                       null,   'Anatidae',         'webbed',      true,  13, '{}'),
  ('Loon, unknown species',       null,                       null,   'Gaviidae',         'webbed',      true,  14, '{}'),
  ('Great Black-backed Gull',     'Larus marinus',            'GBBG', 'Laridae',          'webbed',      false, 100, '{"black-backed gull"}'),
  ('Herring Gull',                'Larus argentatus',         'HERG', 'Laridae',          'webbed',      false, 101, '{}'),
  ('Ring-billed Gull',            'Larus delawarensis',       'RBGU', 'Laridae',          'webbed',      false, 102, '{}'),
  ('Laughing Gull',               'Leucophaeus atricilla',    'LAGU', 'Laridae',          'webbed',      false, 103, '{}'),
  ('Common Tern',                 'Sterna hirundo',           'COTE', 'Laridae',          'webbed',      false, 110, '{}'),
  ('Common Loon',                 'Gavia immer',              'COLO', 'Gaviidae',         'webbed',      false, 120, '{}'),
  ('Red-throated Loon',           'Gavia stellata',           'RTLO', 'Gaviidae',         'webbed',      false, 121, '{}'),
  ('Northern Gannet',             'Morus bassanus',           'NOGA', 'Sulidae',          'totipalmate', false, 130, '{"gannet"}'),
  ('Double-crested Cormorant',    'Nannopterum auritum',      'DCCO', 'Phalacrocoracidae','totipalmate', false, 140, '{}'),
  ('Great Cormorant',             'Phalacrocorax carbo',      'GRCO', 'Phalacrocoracidae','totipalmate', false, 141, '{}'),
  ('Common Eider',                'Somateria mollissima',     'COEI', 'Anatidae',         'webbed',      false, 150, '{"eider"}'),
  ('Razorbill',                   'Alca torda',               'RAZO', 'Alcidae',          'webbed',      false, 160, '{}'),
  ('Dovekie',                     'Alle alle',                'DOVE', 'Alcidae',          'webbed',      false, 161, '{}'),
  ('Brant',                       'Branta bernicla',          'BRAN', 'Anatidae',         'webbed',      false, 170, '{}'),
  ('Sanderling',                  'Calidris alba',            'SAND', 'Scolopacidae',     'other',       false, 180, '{}')
on conflict (common_name) do nothing;
