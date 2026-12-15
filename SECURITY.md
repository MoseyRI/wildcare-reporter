# Security

Wildcare Reporter holds volunteer contact details and exact locations of dead
birds, so access is locked down by default. See
[docs/security-model.md](docs/security-model.md) for how.

## Reporting a problem

Please do not open a public issue. Email the Wildcare project owner directly,
with steps to reproduce. We aim to reply within 5 working days.

## Rules for contributors

- No secret keys in the app, the dashboard or this repository. The app ships
  with the Supabase publishable key only. Secret keys live in Supabase Edge
  Function secrets and GitHub environment secrets.
- Every new table gets Row Level Security and explicit grants in the same
  migration, plus tests in `supabase/tests/`.
- Schema changes go through a pull request and `./scripts/rehearse-db.sh`.
- CI scans every change for leaked secrets (gitleaks).
