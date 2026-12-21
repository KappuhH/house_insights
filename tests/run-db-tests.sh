#!/usr/bin/env bash
# Test supabase/schema.sql tegen een lokale Postgres (16+) met een nagebootste Supabase-omgeving.
# Gebruik: PGHOST=... PGPORT=... PGUSER=postgres tests/run-db-tests.sh
set -euo pipefail
cd "$(dirname "$0")/.."
quiet() { "$@" 2>&1 | { grep -v -E 'NOTICE|^$' || true; }; }
psql -q -v ON_ERROR_STOP=1 -c "drop database if exists house_insights_test" -c "create database house_insights_test" 2>&1 | { grep -v NOTICE || true; }
export PGDATABASE=house_insights_test
quiet psql -q -v ON_ERROR_STOP=1 -f tests/supabase-stub.sql
# Twee keer uitvoeren: het schema moet herhaalbaar zijn.
quiet psql -q -v ON_ERROR_STOP=1 -f supabase/schema.sql
quiet psql -q -v ON_ERROR_STOP=1 -f supabase/schema.sql
psql -qtA -v ON_ERROR_STOP=1 -f tests/rls-test.sql 2>&1 | sed -E 's/^psql:[^ ]+ NOTICE:  //' | grep -v '^$'
