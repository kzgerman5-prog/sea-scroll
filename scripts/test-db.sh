#!/usr/bin/env bash
# Applies the migrations to a LOCAL Postgres and runs the rule tests. Never point this at the real project.
# Usage: DATABASE_URL=postgresql://postgres:postgres@localhost:5433/seascroll npm run test:db
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to a local Postgres}"
cd "$(dirname "$0")/.."
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q "$@"; }
run -f supabase/tests/00_local_stub.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql supabase/seed/places.sql supabase/seed/ai_pals.sql; do run -f "$f" >/dev/null 2>&1 || { run -f "$f"; exit 1; }; done
out=$(run -f supabase/tests/rules.sql 2>&1) || { echo "$out"; echo "A CHECK FAILED" >&2; exit 1; }
echo "$out" | grep -E "ok -|PASSED|FAILED" | sed -e 's/^psql:[^ ]* NOTICE:  //'
echo "$(echo "$out" | grep -c 'ok -') checks passed"
