#!/usr/bin/env bash
# Rehearse all migrations and the access-control tests on a throwaway local
# PostgreSQL cluster (no Docker needed). Nothing outside a temp folder is touched.
#
# Run from the repository root:
#   ./scripts/rehearse-db.sh
#
# Needs PostgreSQL 15+ server binaries (initdb, pg_ctl, psql) on PATH or in
# /usr/lib/postgresql/<version>/bin.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
export PATH="$PGBIN:$PATH"

WORK="$(mktemp -d)"
# initdb refuses to run as root; in containers, run the server as "postgres".
AS=()
if [ "$(id -u)" -eq 0 ]; then
  chown postgres "$WORK"
  AS=(runuser -u postgres --)
fi
PORT="${PORT:-54329}"
cleanup() { ${AS[@]+"${AS[@]}"} pg_ctl -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

${AS[@]+"${AS[@]}"} "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
${AS[@]+"${AS[@]}"} "$PGBIN/pg_ctl" -D "$WORK/data" -o "-k $WORK -p $PORT -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null

cd "$ROOT"  # tests read fixtures by path from the repository root
PSQL=(psql -X -q -t -o /dev/null -v ON_ERROR_STOP=1 -h "$WORK" -p "$PORT" -U postgres -d postgres)

# AUTO_GRANTS=0 mimics a project created with "Grant API access to new tables
# automatically" switched off. Migrations must work either way.
echo "==> Loading local Supabase stub (AUTO_GRANTS=${AUTO_GRANTS:-1})"
if [ "${AUTO_GRANTS:-1}" = "0" ]; then
  grep -v '^alter default privileges in schema public' "$ROOT/supabase/tests/local-stub/supabase_stub.sql" > "$WORK/stub.sql"
else
  cp "$ROOT/supabase/tests/local-stub/supabase_stub.sql" "$WORK/stub.sql"
fi
"${PSQL[@]}" -f "$WORK/stub.sql"

for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "==> Migration $(basename "$f")"
  "${PSQL[@]}" -1 -f "$f"
done

echo "==> Dev seed"
"${PSQL[@]}" -1 -f "$ROOT/supabase/seed.sql"

for t in "$ROOT"/supabase/tests/*.sql; do
  echo "==> Test $(basename "$t")"
  "${PSQL[@]}" -f "$t"
done

echo "All migrations and tests passed."
