-- Wildcare Reporter, Phase 1: private photo storage.
--
-- Bucket "bird-photos" is private: no public URLs. Staff screens use
-- short-lived signed URLs. Object paths are <user id>/<bird id>/<photo id>.<ext>.
--   * Volunteers upload only into their own top-level folder, only for a
--     bird that has not been submitted yet, and cannot overwrite or delete.
--   * Volunteers read their own photos; staff read all.
--   * Size and type limits are enforced by the bucket itself.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bird-photos', 'bird-photos', false, 10485760,
        array['image/jpeg', 'image/png', 'image/heic'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "bird-photos: volunteers upload to own unsubmitted bird folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'bird-photos'
    and name ~ '^[0-9a-f\-]{36}/[0-9a-f\-]{36}/[0-9a-f\-]{36}\.(jpg|jpeg|png|heic)$'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.is_active_user())
    and not exists (
      select 1 from public.birds b where b.id::text = (storage.foldername(name))[2]
    )
  );

create policy "bird-photos: owners and staff read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'bird-photos'
    and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_active_user()))
      or (select private.is_staff())
    )
  );

-- No update or delete policies: uploads cannot be overwritten, and photo
-- deletion is done by an admin Edge Function together with the record.
