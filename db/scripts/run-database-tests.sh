#!/usr/bin/bash -p

set -Eeuo pipefail

ROOT="$(builtin cd -P -- "${BASH_SOURCE[0]%/*}/../.." && builtin pwd -P)"

cd "$ROOT"

umask 077

source "$ROOT/db/scripts/schema-test-helpers.sh"

PROJECT=xie-library-schema-test
CONTAINER="${PROJECT}-postgres-1"
VOLUME="${PROJECT}_postgres_data"
NETWORK="${PROJECT}_database"

verify_target() {
    /usr/bin/env -i \
        PATH=/usr/bin:/bin \
        LANG=C LC_ALL=C TZ=UTC \
        /usr/bin/node "$ROOT/db/scripts/verify-schema-test-target.js"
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

echo "========== BUILD RUNTIME API IMAGE =========="

dc_schema build api

echo "========== DATABASE RUNTIME INTEGRATION =========="

RUNTIME_SUITES=0

for test_file in \
    database-runtime.integration.mjs \
    database-identity.integration.mjs \
    database-transaction.integration.mjs \
    database-commit.integration.mjs \
    database-concurrency.integration.mjs \
    database-failure.integration.mjs \
    database-replacement.integration.mjs \
    database-shutdown.integration.mjs
do
    test -f "apps/api/tests/integration/$test_file"

    /usr/bin/bash -p db/scripts/run-runtime-integration.sh "$test_file"

    RUNTIME_SUITES=$((RUNTIME_SUITES + 1))
done

test "$RUNTIME_SUITES" -eq 8

verify_target
assert_empty_application_data

echo "========== DATABASE PRIVILEGE INTEGRATION =========="

/usr/bin/bash -p db/scripts/run-privilege-integration.sh \
    --confirm-schema-test

verify_target
assert_empty_application_data

echo "========== DATABASE OUTAGE INTEGRATION =========="

/usr/bin/bash -p db/scripts/run-outage-integration.sh \
    --confirm-schema-test

verify_target
assert_empty_application_data
printf '\n=== Live kiosk HTTP authentication ===\n'
/usr/bin/bash -p "$ROOT/db/scripts/run-kiosk-http-integration.sh" --confirm-schema-test
verify_target
assert_empty_application_data

verify_target
assert_empty_application_data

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

echo "PASS: All eight runtime integration suites"
echo "PASS: Privilege rejection and recovery suites"
echo "PASS: Database outage and recovery suite"

echo "ALL DATABASE VERIFICATION SUITES PASSED"
