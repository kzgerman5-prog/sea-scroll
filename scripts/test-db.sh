#!/usr/bin/env bash
# Applies the migrations and seed to a LOCAL Postgres, then runs every rule test.
# Usage: DATABASE_URL=postgresql://postgres:postgres@localhost:54322/postgres npm run test:db
# Never point this at a production project: the tests write fixture rows with fixed ids.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to a local Postgres (for example: supabase start prints one)}"
cd "$(dirname "$0")/.."
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q "$@"; }

node scripts/gen-planner-cases.mjs >/dev/null

run -f supabase/tests/00_local_stub.sql 2>/dev/null
run -f supabase/migrations/0001_init.sql >/dev/null 2>/dev/null
run -f supabase/migrations/0002_seed_nodes.sql >/dev/null 2>/dev/null
run -f supabase/migrations/0003_postmaster.sql >/dev/null
run -f supabase/migrations/0004_no_postmaster_replies.sql >/dev/null

# Each file stops at its first failing check: psql exits non-zero and this script stops too.
for test in supabase/tests/rules.sql supabase/tests/postmaster.sql supabase/tests/generated/planner_cases.sql; do
  if ! out=$(run -f "$test" 2>&1); then
    echo "$out"
    echo "RULE CHECK FAILED in $test" >&2
    exit 1
  fi
  echo "$out" | grep -E "ok -|PASSED" | sed -e 's/^psql:[^ ]* NOTICE:  //'
done
echo "ALL DATABASE CHECKS PASSED"
