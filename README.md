# Wildcare Reporter

iOS and Android app for Wildcare volunteers to record COASST beached-bird
surveys on Rhode Island beaches, with a Supabase backend and a staff
dashboard. Built from the signed-off spec (15 December 2026).

**Phase 1: backend foundation (live).** Database schema, Row Level
Security, private photo storage, invite-only email-code sign-in, and
versioned form definitions.

**Phase 2: phone app (in progress).** The Expo app in [`mobile/`](mobile/README.md):
surveys, birds, GPS, species, photos, an offline outbox, and photo-based
species suggestions (Claude vision; the volunteer confirms). The staff
dashboard is Phase 3.

## Layout

| Path | What it is |
| --- | --- |
| `mobile/` | The iOS and Android app (see [mobile/README.md](mobile/README.md)) |
| `supabase/migrations/` | Reviewed SQL migrations, applied in filename order |
| `supabase/tests/` | Access-control, validation and app-contract tests (plain SQL) |
| `supabase/tests/local-stub/` | Tiny stand-in for Supabase internals, for Docker-free rehearsal |
| `supabase/functions/invite-user/` | Edge Function an admin calls to invite someone |
| `supabase/templates/` | Sign-in code and invite email templates |
| `supabase/config.jsonc` | Local Supabase settings (sign-up off, 10-minute codes, TOTP on) |
| `supabase/seed.sql` | Local-only test beaches |
| `data/reference/` | Generated RI beach and species lists (CSV), their sources, and the script that builds them |
| `scripts/rehearse-db.sh` | Runs every migration and test on a throwaway Postgres |
| `docs/security-model.md` | Who can do what, and how it is enforced |
| `docs/hosted-setup.md` | One-time dashboard settings for the hosted project |

## Data model in one paragraph

A **survey** is one walk of one beach, saved even when no birds are found.
Each **bird** is a record inside a survey, with GPS fix, species (the
volunteer's pick is kept when staff correct it) and 2 to 8 **photos**. Fixed
"core" fields are columns; everything else on the COASST datasheet lives in a
`data` object checked against the record's **protocol version**
(`coasst-wc-2025` today), so fields can change without an app release.

## Run the database tests on your Mac

You need PostgreSQL's server tools once:

```bash
brew install postgresql@17
```

`brew install` downloads and installs Postgres. It is only used by the test
script, which starts its own temporary copy, so you don't need to start the
Postgres service.

Then, in a terminal, from the folder where you cloned this repository:

```bash
cd wildcare-reporter
PGBIN="$(brew --prefix postgresql@17)/bin" ./scripts/rehearse-db.sh
```

- `cd wildcare-reporter` moves into the repository folder.
- `PGBIN=...` tells the script where Homebrew put the Postgres programs.
- The script creates a temporary database, applies every migration, runs every
  test, and deletes it all at the end. It prints `All migrations and tests
  passed.` on success.
- Add `AUTO_GRANTS=0` in front to test as if "Grant API access to new tables
  automatically" were switched off. Migrations work either way.

With Docker Desktop installed you can instead run the full local Supabase
stack: `supabase start` (from the repository folder) applies migrations and
the seed automatically.

## Deploying to the hosted project

Deploys run from GitHub Actions ("Deploy to Supabase") automatically when a
push to `main` changes `supabase/migrations/` or `supabase/functions/`.
Run the tests locally first (`./scripts/rehearse-db.sh`). Setup (once):

1. In GitHub: **Settings > Environments > New environment**, name it
   `production`. Under **Deployment branches and tags**, choose
   **Selected branches and tags** and add `main`, so only `main` can use the
   secrets. (No required reviewers: Mo chose automatic deploys on 16 Dec 2026.)
2. In that environment, add three **environment secrets**:
   - `SUPABASE_ACCESS_TOKEN`: create at https://supabase.com/dashboard/account/tokens
     (name it "wildcare-reporter GitHub deploy").
   - `SUPABASE_PROJECT_REF`: the 20-letter ID in the project's dashboard URL.
   - `SUPABASE_DB_PASSWORD`: the database password set when the project was created.
3. Follow `docs/hosted-setup.md` for the auth settings and the first admin.

## Remaining work before the volunteer pilot

- [x] **Custom SMTP and email templates** (`docs/hosted-setup.md`, step 1.4):
      done 16 Dec 2026 with Resend, sending from wildcare.clinic.
- [ ] Wildcare reviews the generated beach and species lists (`data/reference/`):
      confirm public/private for each beach, add refuges, and add or remove species.
- [ ] COASST defines the "WF" measurement and "Motor" line, so they can be added in a new protocol version.
- [x] Phase 2: photo species suggestions (live 16 Dec 2026; Supabase secret `ANTHROPIC_API_KEY` set).
- [ ] Phase 2: test the app on real phones at a beach with poor signal.
- [ ] **Beach coverage** (spec, "Beach coverage"; approved 16 Dec 2026):
  - [ ] Wildcare picks representative survey beaches (ask COASST East Coast for site-selection guidance).
  - [x] Volunteers choose their own beaches in the app ("Choose your beaches", up to 3 each; beaches needing walkers listed first) and can leave one (migration 13: `adopt_beach`, `leave_beach`, `beach_walker_counts`).
  - [ ] Staff adjust adoptions and walk intervals in the Phase 3 dashboard. Aim for 2 or 3 walkers per beach.
  - [x] App: adopted beaches listed first with next due date; surveys of other beaches labelled incidental (Phase 2, migration 12).
  - [ ] Until the dashboard exists, staff changes (extra beaches, different intervals) are made with SQL on `public.beach_adoptions`.
  - [ ] Due and overdue reminders to adopters (Phase 3).
  - [ ] Staff coverage map: adopted, due, overdue, no adopters (Phase 3).
  - [ ] Exports keep incidental surveys separate from regular ones (Phase 3).
- [ ] Android map: a Google Maps SDK key restricted to the app (see `mobile/README.md`).
- [ ] Phase 3 staff dashboard (see the spec), including the coverage features above.
- [ ] Wildcare orgAdmins approve the AI provider terms for species suggestions.

## Security

See [SECURITY.md](SECURITY.md) and [docs/security-model.md](docs/security-model.md).
