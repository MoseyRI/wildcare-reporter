-- Wildcare Reporter, Phase 1: first protocol version, from the 2025 COASST
-- West Coast datasheets (cover sheet and beached bird sheet).
--
-- Core fields (record IDs, beach, date, start/end time, participants, GPS
-- location, reporter, refound, tag number, species, photos) are table columns
-- and are NOT listed here. Everything else is a form field and can change in
-- a later protocol version without an app release.
--
-- Open item: the sheet's "WF" measurement and "Motor" line are left out
-- until COASST defines them.

insert into public.protocol_versions (id, name, description, status)
values ('coasst-wc-2025', 'COASST West Coast 2025',
        'Starting point from the 2025 COASST West Coast datasheets. Expect an East Coast version.',
        'draft');

-- Small helper for readable option lists in this file only.
create function pg_temp.opts(variadic p text[])
returns jsonb language sql immutable as $$
  select jsonb_agg(jsonb_build_object('value', split_part(x, '|', 1), 'label', split_part(x, '|', 2)) order by n)
  from unnest(p) with ordinality as t(x, n);
$$;

insert into public.form_fields
  (protocol_version_id, form, section, sort_order, key, label, field_type, options, units, required,
   depends_on, min_value, max_value, max_length, help_text)
values
  -- ---------------- Survey (cover sheet) ----------------
  ('coasst-wc-2025','survey','Survey',10,'whole_beach_surveyed','Whole beach surveyed','boolean',null,null,true,null,null,null,null,
     'Did you assess the whole beach segment?'),
  ('coasst-wc-2025','survey','Survey',20,'weather','Weather','choice',
     pg_temp.opts('sun|Sun','clouds|Clouds','fog|Fog','rain|Rain','snow|Snow'),null,true,null,null,null,null,null),
  ('coasst-wc-2025','survey','Travel time',30,'travel_out_min','Travel time out','integer',null,'min',false,null,0,600,null,
     'Minutes from start to turnaround.'),
  ('coasst-wc-2025','survey','Travel time',31,'travel_back_min','Travel time back','integer',null,'min',false,null,0,600,null,
     'Minutes from turnaround back to start.'),
  ('coasst-wc-2025','survey','Human use',40,'people_count','People','integer',null,null,false,null,0,10000,null,null),
  ('coasst-wc-2025','survey','Human use',41,'dogs_count','Dogs','integer',null,null,false,null,0,10000,null,null),
  ('coasst-wc-2025','survey','Human use',42,'vehicles_count','Vehicles','integer',null,null,false,null,0,10000,null,null),
  ('coasst-wc-2025','survey','Human use',43,'tracks_present','Tracks present','boolean',null,null,false,null,null,null,null,
     'Vehicle or other tracks seen on the beach.'),
  ('coasst-wc-2025','survey','Oil',50,'oil_frequency','Oil','choice',
     pg_temp.opts('none|None','every_1km|Every 1 km','every_100m|Every 100 m','every_10m|Every 10 m','every_1m|Every 1 m'),
     null,false,null,null,null,null,null),
  ('coasst-wc-2025','survey','Oil',51,'oil_types','Oil type','multi_choice',
     pg_temp.opts('sheen|Sheen','tarballs|Tarballs','goopy|Goopy','mousse|Mousse'),
     null,true,'{"key":"oil_frequency","not_in":["none"]}',null,null,null,null),
  ('coasst-wc-2025','survey','Beach',60,'driftwood_frequency','Driftwood','choice',
     pg_temp.opts('none|None','patchy|Patchy','continuous|Continuous'),null,false,null,null,null,null,null),
  ('coasst-wc-2025','survey','Beach',61,'driftwood_size','Driftwood size','choice',
     pg_temp.opts('lt_20cm|Under 20 cm','20cm_1m|20 cm to 1 m','gt_1m|Over 1 m'),
     null,false,'{"key":"driftwood_frequency","not_in":["none"]}',null,null,null,null),
  ('coasst-wc-2025','survey','Beach',62,'wrack_frequency','Wrack','choice',
     pg_temp.opts('none|None','patchy|Patchy','continuous|Continuous'),null,false,null,null,null,null,null),
  ('coasst-wc-2025','survey','Marine mammals',70,'marine_mammals_count','Beached marine mammals','integer',null,null,false,null,0,1000,null,
     'Number of individuals.'),
  ('coasst-wc-2025','survey','Marine mammals',71,'marine_mammals_note','Marine mammal notes','text',null,null,false,null,null,null,500,null),
  ('coasst-wc-2025','survey','Comments',90,'comments','Comments','text',null,null,false,null,null,null,1000,null),

  -- ---------------- Bird (beached bird sheet) ----------------
  ('coasst-wc-2025','bird','Where found',10,'where_found','Where found','choice',
     pg_temp.opts('high|High','wrack|Wrack','surf|Surf'),null,true,null,null,null,null,null),
  ('coasst-wc-2025','bird','Body',20,'body_intact','Body intact','boolean',null,null,true,null,null,null,null,
     'Turn off to record which parts are present.'),
  ('coasst-wc-2025','bird','Body',21,'body_head','Head present','boolean',null,null,true,'{"key":"body_intact","in":[false]}',null,null,null,null),
  ('coasst-wc-2025','bird','Body',22,'body_breast','Breast present','boolean',null,null,true,'{"key":"body_intact","in":[false]}',null,null,null,null),
  ('coasst-wc-2025','bird','Body',23,'feet_count','Feet present','integer',null,null,true,'{"key":"body_intact","in":[false]}',0,2,null,null),
  ('coasst-wc-2025','bird','Body',24,'wing_right','Right wing present','boolean',null,null,true,'{"key":"body_intact","in":[false]}',null,null,null,null),
  ('coasst-wc-2025','bird','Body',25,'wing_left','Left wing present','boolean',null,null,true,'{"key":"body_intact","in":[false]}',null,null,null,null),
  ('coasst-wc-2025','bird','Condition',30,'foot_condition','Foot condition','choice',
     pg_temp.opts('pliable|Pliable','stiff|Stiff','rotten|Rotten'),null,false,null,null,null,null,null),
  ('coasst-wc-2025','bird','Condition',31,'eyes','Eyes','choice',
     pg_temp.opts('clear|Clear','sunk|Sunk','gone|Gone'),null,false,null,null,null,null,null),
  ('coasst-wc-2025','bird','Measurements',40,'tarsus_mm','Tarsus','number',null,'mm',false,null,1,200,null,null),
  ('coasst-wc-2025','bird','Measurements',41,'bill_mm','Bill','number',null,'mm',false,null,1,300,null,null),
  ('coasst-wc-2025','bird','Measurements',42,'wing_cm','Wing','number',null,'cm',false,null,1,120,null,null),
  ('coasst-wc-2025','bird','Details',50,'age','Age','choice',
     pg_temp.opts('adult|Adult','immature|Immature'),null,false,null,null,null,null,null),
  ('coasst-wc-2025','bird','Details',51,'sex','Sex','choice',
     pg_temp.opts('male|Male','female|Female'),null,false,null,null,null,null,'Only if known.'),
  ('coasst-wc-2025','bird','Details',52,'plumage','Plumage','choice',
     pg_temp.opts('breeding|Breeding','non_breeding|Non-breeding'),null,false,null,null,null,null,null),
  ('coasst-wc-2025','bird','Flags',60,'banded','Banded','boolean',null,null,false,null,null,null,null,null),
  ('coasst-wc-2025','bird','Flags',61,'band_type','Band type','choice',
     pg_temp.opts('usfws|USFWS band','research|Research band'),null,true,'{"key":"banded","in":[true]}',null,null,null,null),
  ('coasst-wc-2025','bird','Flags',62,'band_number','Band number','text',null,null,false,'{"key":"banded","in":[true]}',null,null,40,null),
  ('coasst-wc-2025','bird','Flags',63,'oiled','Oiled','boolean',null,null,false,null,null,null,null,null),
  ('coasst-wc-2025','bird','Flags',64,'entangled','Entangled','boolean',null,null,false,null,null,null,null,null),
  ('coasst-wc-2025','bird','Flags',65,'entanglement_type','Entanglement type','multi_choice',
     pg_temp.opts('line|Line','net|Net','plastic|Plastic'),null,true,'{"key":"entangled","in":[true]}',null,null,null,null),
  ('coasst-wc-2025','bird','Flags',66,'collected','Collected','boolean',null,null,false,null,null,null,null,
     'Double-bag any carcass and wear gloves.'),
  ('coasst-wc-2025','bird','Flags',67,'sample_id','Sample ID','text',null,null,true,'{"key":"collected","in":[true]}',null,null,40,null),
  ('coasst-wc-2025','bird','Notes',90,'notes','Notes','text',null,null,false,null,null,null,2000,null);

update public.protocol_versions
  set status = 'published', published_at = now()
  where id = 'coasst-wc-2025';

update public.app_settings set current_protocol_version_id = 'coasst-wc-2025';
