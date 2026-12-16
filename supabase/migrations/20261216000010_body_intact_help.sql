-- Clearer help for "Body intact" (feedback from testing: the old seed text said
-- "turn off", but the question is answered Yes / No).
update public.form_fields
   set help_text = 'Is the whole bird there? Yes: nothing is missing. No: some parts are missing (scavenged or rotted), and the app then asks which parts are present.'
 where protocol_version_id = 'coasst-wc-2025' and form = 'bird' and key = 'body_intact';
