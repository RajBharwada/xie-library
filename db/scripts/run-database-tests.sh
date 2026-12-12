#!/usr/bin/env bash

set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

cd "$ROOT"

umask 077

source "$ROOT/db/scripts/schema-test-helpers.sh"

PROJECT=xie-library-schema-test
CONTAINER="${PROJECT}-postgres-1"
VOLUME="${PROJECT}_postgres_data"
NETWORK="${PROJECT}_database"

verify_target() {
    test "$(docker inspect "$CONTAINER" \
        --format '{{index .Config.Labels "com.docker.compose.project"}}')" \
        = "$PROJECT"

    test "$(docker inspect "$CONTAINER" \
        --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}')" \
        = "$VOLUME"

    test "$(docker inspect "$CONTAINER" \
        --format '{{.State.Health.Status}}')" \
        = "healthy"

    test "$(docker network inspect "$NETWORK" \
        --format '{{.Internal}}')" \
        = "true"

    test "$(docker network inspect "$NETWORK" \
        --format '{{range .Containers}}{{println .Name}}{{end}}')" \
        = "$CONTAINER"

    test "$(docker inspect "$CONTAINER" \
        --format '{{len .NetworkSettings.Networks}}')" \
        = "1"

    test -z "$(docker port "$CONTAINER")"
}

assert_empty_application_data() {
    local result

    result="$(db_schema_bootstrap -Atc "
        SELECT
            (SELECT COUNT(*) FROM public.people)
          + (SELECT COUNT(*) FROM public.visits)
          + (SELECT COUNT(*) FROM public.staff)
          + (SELECT COUNT(*) FROM public.sessions)
          + (SELECT COUNT(*) FROM public.login_otps)
          + (SELECT COUNT(*) FROM public.kiosk_devices)
          + (SELECT COUNT(*) FROM public.audit_log)
          + (SELECT COUNT(*) FROM public.import_batches)
          + (SELECT COUNT(*) FROM public.kiosk_scan_requests)
          + (SELECT COUNT(*) FROM public.totp_challenges)
          + (SELECT COUNT(*) FROM public.auth_rate_limit_events);
    ")"

    if [[ "$result" != "0" ]]; then
        echo "Application test database is not empty" >&2
        exit 1
    fi

    test "$(db_schema_bootstrap -Atc "
        SELECT COUNT(*) FROM public.settings;
    ")" = "4"
}

if [[ $# -ne 1 || "$1" != "--confirm-schema-test" ]]; then
    echo "Usage: $0 --confirm-schema-test" >&2
    exit 1
fi

echo "========== VERIFY ISOLATED DATABASE =========="

verify_target

echo "========== BUILD MIGRATION IMAGE =========="

dc_schema --profile tools build migrations

echo "========== MIGRATION SECURITY PREFLIGHT =========="

dc_schema --profile tools run --rm --no-deps migrations check

echo "========== APPLY APPLICATION MIGRATIONS =========="

dc_schema --profile tools run --rm --no-deps migrations up

test "$(db_schema_bootstrap -Atc "
    SELECT COUNT(*) FROM library_meta.pgmigrations;
")" = "4"

echo "========== MIGRATION IDEMPOTENCY =========="

RESULT="$(dc_schema --profile tools \
    run --rm --no-deps migrations up)"

printf '%s\n' "$RESULT"

grep -Fxq \
    'Migration execution completed: 0 applied' \
    <<< "$RESULT"

verify_target

assert_empty_application_data

echo "========== SQL FUNCTIONAL TESTS =========="

SUITES=0

for file in db/tests/00[1-4]_*.test.sql
do
    test -f "$file"

    printf '\nExecuting %s\n' "$file"

    db_schema_bootstrap < "$file"

    SUITES=$((SUITES + 1))

    echo "PASS: $file"
done

test "$SUITES" = "4"

assert_empty_application_data

echo "========== RATE LIMIT CONCURRENCY =========="

bash db/scripts/run-integration-tests.sh \
    concurrency.integration.js

echo "========== OTP CONCURRENCY =========="

bash db/scripts/run-otp-integration.sh

echo "========== TOTP CONCURRENCY =========="

bash db/scripts/run-totp-integration.sh

echo "========== KIOSK CONCURRENCY =========="

bash db/scripts/run-kiosk-integration.sh

echo "========== FINAL DATABASE VERIFICATION =========="

verify_target

assert_empty_application_data

test "$(db_schema_bootstrap -Atc "
    SELECT COUNT(*)
    FROM pg_constraint
    WHERE connamespace IN (
        'public'::regnamespace,
        'library_meta'::regnamespace
    )
    AND NOT convalidated;
")" = "0"

test "$(db_schema_bootstrap -Atc "
    SELECT COUNT(*)
    FROM pg_index AS i
    JOIN pg_class AS c ON c.oid = i.indexrelid
    WHERE c.relnamespace IN (
        'public'::regnamespace,
        'library_meta'::regnamespace
    )
    AND (NOT i.indisvalid OR NOT i.indisready);
")" = "0"

echo "PASS: All four SQL functional suites"
echo "PASS: All four concurrency integration suites"
echo "PASS: No residual application test records"
echo "PASS: Database constraints and indexes valid"

echo "ALL DATABASE VERIFICATION SUITES PASSED"
