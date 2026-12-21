#!/usr/bin/env bash
# Runs the migrations and access-rule tests on a throwaway local Postgres 16.
# Usage: supabase/tests/run.sh   (needs Postgres 16 server binaries installed)
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
bin="${PG_BIN:-/usr/lib/postgresql/16/bin}"
data="$(mktemp -d)"
port="${PG_TEST_PORT:-54329}"
run_as=()
if [ "$(id -u)" = "0" ]; then
  chown -R postgres "$data"
  run_as=(sudo -u postgres)
fi

cleanup() { "${run_as[@]}" "$bin/pg_ctl" -D "$data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$data"; }
trap cleanup EXIT

"${run_as[@]}" "$bin/initdb" -D "$data" -U postgres --auth=trust >/dev/null
"${run_as[@]}" "$bin/pg_ctl" -D "$data" -o "-p $port -k /tmp -c listen_addresses=''" -w start >/dev/null

psql_cmd=(psql -h /tmp -p "$port" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)

"${psql_cmd[@]}" -f "$here/supabase_stub.sql"
for f in "$root"/supabase/migrations/*.sql; do
  echo "migrate: $(basename "$f")"
  "${psql_cmd[@]}" -f "$f"
done
"${psql_cmd[@]}" -o /dev/null -f "$here/access_rules.sql" 2>&1 | sed 's/^psql:[^ ]* NOTICE:  /  /'
