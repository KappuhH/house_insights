#!/usr/bin/env bash
# Test supabase/schema.sql tegen een lokale Postgres (16+) met een nagebootste Supabase-omgeving.
# Gebruik: PGHOST=... PGPORT=... PGUSER=postgres tests/run-db-tests.sh
set -euo pipefail
cd "$(dirname "$0")/.."
psql -qc "drop database if exists house_insights_test" -c "create database house_insights_test" >/dev/null 2>&1
export PGDATABASE=house_insights_test
psql -q -v ON_ERROR_STOP=1 -f tests/supabase-stub.sql >/dev/null 2>&1
# Twee keer uitvoeren: het schema moet herhaalbaar zijn.
psql -q -v ON_ERROR_STOP=1 -f supabase/schema.sql 2>/dev/null >/dev/null 2>&1
psql -q -v ON_ERROR_STOP=1 -f supabase/schema.sql 2>/dev/null >/dev/null 2>&1
psql -qtA -v ON_ERROR_STOP=1 -f tests/rls-test.sql 2>&1 | sed -E 's/^psql:[^ ]+ NOTICE:  //' | grep -v '^$'
