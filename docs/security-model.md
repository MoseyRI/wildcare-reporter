# Security model (Phase 1)

This is how the database enforces the spec's "Privacy and application
security" section. Every rule below is checked by
`supabase/tests/01_access_and_validation.sql`.

## Who can do what

| Action | Volunteer | Reviewer (2FA) | Admin (2FA) |
| --- | --- | --- | --- |
| Read own profile, role, surveys, birds, photos | Yes | Yes | Yes |
| Read other people's profiles and reports | No | Yes | Yes |
| Submit a survey (with birds and photos) | Yes, via `submit_survey()` only | Yes | Yes |
| Edit a report after upload | No | Yes (validated, audited) | Yes |
| Delete a report | No | No | Yes (audited) |
| Edit beaches, species, form drafts, settings | No | No | Yes |
| Invite, change roles, deactivate, anonymise | No | No | Yes |
| Change or delete the audit log | No | No | No (nobody can) |

- **Staff need a second factor.** Reviewer and admin powers apply only when the
  session's JWT has `aal = aal2` (signed in with an authenticator app). A
  reviewer signed in with only an email code is treated like a volunteer.
- **Roles are server-side.** They live in `user_roles`, which has no write
  policies. Only `admin_set_role()` changes them, and it refuses to remove the
  last active admin.
- **Deactivated users lose access immediately.** Every policy checks
  `is_active`, and their sessions are deleted.
- **Anonymous callers get nothing.** No table or function is granted to `anon`.

## Write path for volunteers

Volunteers have no INSERT grant on `surveys`, `birds` or `bird_photos`. The
app calls `submit_survey(payload)`, which in one transaction:

1. Checks the caller is signed in and active.
2. Returns `duplicate` if the same volunteer already uploaded that survey ID
   (safe retries from the offline outbox); rejects another user's ID.
3. Inserts the survey and birds with `reporter_id = auth.uid()`, never a value
   from the phone.
4. Validates every form field against the record's own protocol version:
   unknown keys, missing required fields (including conditional ones), wrong
   types, out-of-range numbers, over-long text and invalid options are all
   rejected.
5. Requires 2 to 8 photos per bird, including a dorsal and a ventral view, and
   confirms each photo is already in the caller's own storage folder.

## Photos

- Bucket `bird-photos` is private, 10 MB per file, JPEG/PNG/HEIC only.
- Paths are `<user id>/<bird id>/<photo id>.<ext>`. Volunteers can upload only
  into their own folder, only for a bird not yet submitted, and cannot
  overwrite or delete.
- Staff view photos with short-lived signed URLs (Phase 3 dashboard).
- EXIF stripping happens on the phone before upload (Phase 2).

## Form definitions

- Published protocol versions and their fields are read-only, enforced by
  triggers, so old records always match the form they were filled in with.
- Changes are made in a draft (`admin_clone_protocol`), then published.
- Retired options stay valid on old records.

## Audit log

Triggers write `audit_log` rows for edits and deletions of reports, profile and
role changes, invitations, settings, beaches, species and form definitions.
Update, delete and truncate on `audit_log` raise an error for every role,
including the database owner.

## Secrets

- The app and dashboard use the **publishable** key only.
- The `invite-user` Edge Function uses the **secret** key, and only after the
  database has confirmed the caller is an admin with 2FA.
- Deploy credentials live in the GitHub `production` environment, which
  requires a manual approval.

## Phone app

- Ships only the Supabase URL and publishable key; the build refuses a key
  that looks secret. All access decisions stay on the server.
- Session tokens live in the iOS Keychain / Android Keystore via
  `expo-secure-store` (this device only, after first unlock).
- Reports and photos wait in the app's private sandbox (SQLite and files).
  Android cloud backup is disabled. Signing out wipes them after a warning.
- Photos are re-encoded before upload, which strips EXIF (including the
  phone's GPS). Uploads go only to `<user id>/<bird id>/<photo id>.jpg`, the
  path the storage policy allows, and cannot overwrite.
- Location permission is foreground-only; background location, microphone
  and contacts permissions are blocked in the build.
- `supabase/tests/02_app_payload.sql` checks the app's reads work under RLS
  and that the app's exact upload payload is accepted.
