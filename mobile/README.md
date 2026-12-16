# Wildcare Reporter phone app

Expo (SDK 58) app for iOS and Android. Volunteers start a survey on a beach,
record each dead bird (GPS, species, COASST datasheet fields, back and belly
photos), and submit the survey, even with no signal. Surveys wait in an
outbox on the phone and upload when signal returns.

## How it fits together

| Path | What it does |
| --- | --- |
| `src/app/` | Screens (Expo Router): sign-in, home and outbox, new survey, survey, bird |
| `src/components/` | Species and beach pickers, GPS and map card, photo shot list, form renderer |
| `src/lib/db.ts`, `repo.ts` | On-phone SQLite database: cached lists and the outbox |
| `src/lib/refData.ts` | Downloads beaches, species, form fields, settings and your profile |
| `src/lib/sync.ts` | Uploads photos, then calls `submit_survey`, with retries |
| `src/lib/forms.ts`, `payload.ts` | Form rules and the upload payload (mirror the server's checks) |
| `src/lib/__tests__/` | Unit tests (Vitest) |

The form fields come from the server (`form_fields` table), so a datasheet
change in a new protocol version needs no app release.

## Run it on your phone (first time)

You need a Mac with Node.js 22 or later, and the free **Expo Go** app on your
iPhone or Android phone. Your phone and Mac must be on the same Wi-Fi.

1. Open Terminal (or the VS Code terminal) and go to the app folder inside
   your copy of the repository:

   ```bash
   cd wildcare-reporter/mobile
   ```

2. Install the app's libraries. `npm ci` installs exactly the versions in
   `package-lock.json`:

   ```bash
   npm ci
   ```

3. Create your settings file from the example:

   ```bash
   cp .env.example .env.local
   ```

   Open `.env.local` in VS Code and fill in the two values from the Supabase
   dashboard (**Project Settings > API Keys**): the project URL
   (`https://<project ref>.supabase.co`) and the **publishable** key
   (starts `sb_publishable_`). Never use the secret or service-role key here;
   the app refuses to build with one. `.env.local` is ignored by git.

4. Start the development server:

   ```bash
   npx expo start
   ```

   A QR code appears. On iPhone, scan it with the Camera app; on Android,
   scan it from inside Expo Go. The app opens in Expo Go.

5. Sign in with an email that has been invited through the staff tools. Note:
   until custom SMTP and the code email template are set up (see the root
   README), Supabase's default email sends a link rather than a 6-digit code.

Expo Go is fine for trying the app. On Android, the map needs a Google Maps
key in a real build (see below); without one the app shows coordinates only.

## Checks

From `wildcare-reporter/mobile`:

```bash
npm run typecheck   # TypeScript
npx eslint .        # lint
npm test            # unit tests
```

The database side of the upload is tested by `supabase/tests/02_app_payload.sql`,
which submits the exact payload the app builds (`supabase/tests/fixtures/`).
If you change `payload.ts`, refresh the fixture with
`UPDATE_FIXTURES=1 npm test` and run `./scripts/rehearse-db.sh` from the
repository root.

## Builds for TestFlight and Play internal testing (pilot)

Builds run in the cloud with EAS (`eas.json`); no Xcode or Android Studio
needed. This comes at the pilot stage (Phase 4):

1. Create an Expo account and run `npx eas-cli@latest login`, then
   `npx eas-cli@latest init` in this folder to link the project.
2. Add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   as EAS environment variables for `preview` and `production`. For
   Android maps, add `GOOGLE_MAPS_ANDROID_API_KEY` (a Maps SDK for Android
   key restricted to package `org.wildcare.reporter` and the app's signing
   certificate).
3. `npx eas-cli@latest build --profile preview --platform all`.

The iOS bundle ID is `org.wildcare.reporter`; change it in `app.config.ts`
before the first build if Wildcare's Apple account uses a different prefix.

## Security notes

- The app holds no secrets: only the Supabase URL and publishable key.
  Row Level Security and `submit_survey` decide what a volunteer can do.
- Sign-in tokens are stored in the iOS Keychain / Android Keystore
  (`expo-secure-store`, this-device-only), never in plain storage.
- HTTPS only (plain HTTP is accepted only for a local Supabase in development).
- Photos are re-encoded on the phone (about 2048 px, JPEG 80%), which removes
  EXIF metadata such as embedded GPS and device details. Originals stay in
  the app's private storage until the survey uploads, then are deleted.
- Location is requested only while the app is open; background location,
  microphone and contacts permissions are blocked. Android cloud backup is off.
- Signing out deletes all local data, after a warning if anything has not uploaded.
