-- Wildcare Reporter: plain-language help text on the survey and bird forms.
--
-- Help text explains a field; it never changes what a valid answer is. So,
-- unlike labels, options and rules, it may now be edited on a published
-- protocol version (by admins, through the existing form_fields update
-- policy). Every other column of a published field stays read-only.

create or replace function private.guard_form_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.protocol_status;
  v_version text := coalesce(new.protocol_version_id, old.protocol_version_id);
begin
  select status into v_status from public.protocol_versions where id = v_version;
  -- Parent draft already removed: this is its ON DELETE CASCADE.
  if v_status is null and tg_op = 'DELETE' then
    return old;
  end if;
  if tg_op = 'UPDATE' and new.protocol_version_id <> old.protocol_version_id then
    raise exception 'fields cannot move between protocol versions' using errcode = '42501';
  end if;
  -- Help text only: allowed on any version.
  if tg_op = 'UPDATE'
     and (to_jsonb(new) - 'help_text') = (to_jsonb(old) - 'help_text') then
    if new.help_text is not null and char_length(new.help_text) > 1000 then
      raise exception 'help text is limited to 1000 characters' using errcode = '22001';
    end if;
    return new;
  end if;
  if v_status is distinct from 'draft' then
    raise exception 'protocol version % is % and cannot be edited; create a new version', v_version, v_status
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

-- Help text for terms volunteers may not know (COASST datasheet wording).
update public.form_fields f
set help_text = h.help
from (values
  ('survey', 'whole_beach_surveyed',
   'Yes if you walked and checked the whole beach segment, end to end. No if you stopped early or skipped part of it.'),
  ('survey', 'travel_out_min',
   'Minutes from your start point to the turnaround. Filled in when you tap Turnaround; you can correct it.'),
  ('survey', 'travel_back_min',
   'Minutes from the turnaround back to the start. Filled in when you tap End survey; you can correct it.'),
  ('survey', 'tracks_present',
   'Tire or vehicle tracks on the sand.'),
  ('survey', 'oil_frequency',
   'How often you saw oil along the beach: none, or roughly one patch every 1 km, 100 m, 10 m or 1 m.'),
  ('survey', 'oil_types',
   'Sheen: thin rainbow film on water or wet sand. Tarballs: hard, dark lumps. Goopy: soft, sticky oil. Mousse: frothy, brownish oil mixed with water.'),
  ('survey', 'driftwood_frequency',
   'Wood washed up on the beach. Patchy: scattered pieces. Continuous: an unbroken line along the beach.'),
  ('survey', 'driftwood_size',
   'The size of most of the driftwood pieces.'),
  ('survey', 'wrack_frequency',
   'Wrack is the line of seaweed, eelgrass, shells and other debris the tide leaves on the beach, usually at the high-tide mark. Dead birds often wash up in it, so search it carefully. Patchy: scattered clumps. Continuous: an unbroken line.'),
  ('survey', 'marine_mammals_count',
   'Dead seals, dolphins, whales or porpoises seen on the beach. Enter 0 if none.'),
  ('bird', 'where_found',
   'High: above the high-tide line, toward the dunes. Wrack: in the line of seaweed and debris left by the tide. Surf: at the water''s edge or in the waves.'),
  ('bird', 'body_intact',
   'Yes if the whole bird is there. No if parts are missing (scavenged or decomposed); then say which parts are present.'),
  ('bird', 'foot_condition',
   'Pliable: bends easily (recent death). Stiff: rigid. Rotten: decomposing.'),
  ('bird', 'eyes',
   'Clear: eyes look fresh. Sunk: eyes have sunk in. Gone: eyes missing. This helps estimate how long the bird has been dead.'),
  ('bird', 'tarsus_mm',
   'The tarsus is the lower leg bone, between the "ankle" joint and the foot. Measure its length in millimetres.'),
  ('bird', 'bill_mm',
   'Bill length in millimetres, from where the feathers start on top of the bill to the tip.'),
  ('bird', 'wing_cm',
   'Wing length in centimetres, from the bend of the folded wing to the tip of the longest feather.'),
  ('bird', 'plumage',
   'Breeding: the bird''s bright breeding-season feathers. Non-breeding: duller winter feathers. Leave blank if unsure.'),
  ('bird', 'age',
   'Leave blank if unsure. Immature birds often have browner or mottled feathers.'),
  ('bird', 'banded',
   'A metal or coloured ring on the leg. Report the band number: it tells researchers where the bird came from.'),
  ('bird', 'oiled',
   'Oil on the feathers: dark, matted or sticky patches.'),
  ('bird', 'entangled',
   'Caught in fishing line, net, plastic or other debris.')
) as h(form, key, help)
where f.protocol_version_id = 'coasst-wc-2025'
  and f.form = h.form::public.form_kind
  and f.key = h.key;
