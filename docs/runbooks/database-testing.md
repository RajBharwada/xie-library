# Database Testing Runbook

## 1. Purpose

This runbook describes how developers can independently provision, migrate, test and populate isolated PostgreSQL environments for the XIE Library Attendance System.

All test records are synthetic. Real student, faculty or staff records must never be used in these environments.

## 2. Prerequisites

- Linux or Windows with WSL2.
- Git.
- Node.js 22.23.2.
- npm 10.
- Docker Engine or Docker Desktop with WSL integration.
- Docker Compose v2.
- Repository access.
- Installed workspace dependencies.

Run all commands from the repository root.

```bash
npm ci
docker info
docker compose version
```

## 3. Database environments

| Environment       | Compose project         | Environment file |
| ----------------- | ----------------------- | ---------------- |
| Development       | xie-library             | .env             |
| Schema testing    | xie-library-schema-test | .env.schema-test |
| Synthetic dataset | xie-library-fresh-test  | .env.fresh-test  |

Each test environment uses an independent PostgreSQL volume, internal Docker network and independently generated credentials.

PostgreSQL ports are not published to the host.

## 4. Generate test credentials

```bash
node db/scripts/create-test-env.js schema-test
node db/scripts/create-test-env.js fresh-test
```

Generate only the profiles that are required.

The generator refuses to overwrite existing environment files and does not support production profiles.

Generated environment files must remain Git-ignored and have permissions set to 600.

Never commit, distribute or print their contents.

## 5. Provision the schema-test database

```bash
source db/scripts/schema-test-helpers.sh

dc_schema up -d --wait postgres

dc_schema --profile tools build migrations

dc_schema --profile tools run --rm migrations check

dc_schema --profile tools run --rm migrations up
```

Verify database provisioning:

```bash
dc_schema exec -T postgres \
  bash /usr/local/bin/postgres-healthcheck.sh
```

Verify migration idempotency:

```bash
dc_schema --profile tools run --rm migrations up
```

A repeated migration execution must report no pending migrations.

## 6. Database roles

The database uses three separate roles:

- `library_bootstrap`: database provisioning and administrative maintenance.
- `library_migrate`: restricted schema owner and migration executor.
- `library_app`: restricted application data access.

The application must never connect using the bootstrap or migration role.

The schema-test helpers provide:

```bash
db_schema_bootstrap
db_schema_migrate
db_schema_app
```

The fresh-test helpers provide:

```bash
db_fresh_bootstrap
db_fresh_migrate
db_fresh_app
```

## 7. Execute schema functional tests

Use an empty, isolated schema-test database.

```bash
(
  set -e

  source db/scripts/schema-test-helpers.sh

  for test in db/tests/00*.test.sql
  do
    db_schema_bootstrap < "$test"
  done
)
```

The functional suites cover:

- Core schema constraints and privileges: 67 assertions.
- Kiosk request idempotency: 20 assertions.
- TOTP security schema: 29 assertions.
- Authentication rate-limit storage: 27 assertions.

Total: 143 assertions.

The tests use transactions and roll back their fixtures. PostgreSQL sequence counters may advance despite transaction rollback.

Do not execute these tests against a populated or production database.

## 8. Execute database integration tests

Run these suites sequentially:

```bash
(
  set -e

  bash db/scripts/run-integration-tests.sh

  bash db/scripts/run-otp-integration.sh

  bash db/scripts/run-totp-integration.sh

  bash db/scripts/run-kiosk-integration.sh
)
```

Expected assertions:

| Suite             | Assertions |
| ----------------- | ---------: |
| Rate limiting     |          9 |
| OTP concurrency   |         20 |
| TOTP concurrency  |         25 |
| Kiosk concurrency |         25 |
| Total             |         79 |

The integration runners use independent restricted PostgreSQL connections and synthetic fixtures.

They verify database transaction behavior, locking, rollback, replay prevention and concurrency.

These are reference transaction tests. They do not replace production repository or end-to-end application tests.

Do not run multiple integration suites simultaneously against the same test database.

## 9. Verify fixture cleanup

```bash
db_schema_migrate <<'SQL'
SELECT 'people' AS table_name, COUNT(*) FROM public.people
UNION ALL
SELECT 'visits', COUNT(*) FROM public.visits
UNION ALL
SELECT 'staff', COUNT(*) FROM public.staff
UNION ALL
SELECT 'sessions', COUNT(*) FROM public.sessions
UNION ALL
SELECT 'login_otps', COUNT(*) FROM public.login_otps
UNION ALL
SELECT 'kiosk_devices', COUNT(*) FROM public.kiosk_devices
UNION ALL
SELECT 'kiosk_scan_requests', COUNT(*) FROM public.kiosk_scan_requests
UNION ALL
SELECT 'totp_challenges', COUNT(*) FROM public.totp_challenges
UNION ALL
SELECT 'auth_rate_limit_events', COUNT(*) FROM public.auth_rate_limit_events
UNION ALL
SELECT 'audit_log', COUNT(*) FROM public.audit_log
UNION ALL
SELECT 'import_batches', COUNT(*) FROM public.import_batches
ORDER BY table_name;
SQL
```

All eleven transactional table counts must be zero after successful cleanup.

The settings table must retain its four default configuration records.

## 10. Provision a synthetic dataset

Generate the fresh-test environment if it does not already exist.

```bash
source db/scripts/fresh-test-helpers.sh

dc_fresh up -d --wait postgres

dc_fresh --profile tools build migrations

dc_fresh --profile tools run --rm migrations up
```

Execute the synthetic seed:

```bash
bash db/scripts/run-synthetic-seed.sh \
  --confirm-fresh-test
```

The seed runner requires explicit confirmation, a healthy isolated database, the expected project and volume, and an empty application database.

It refuses repeated execution against a populated database.

## 11. Synthetic dataset characteristics

The dataset contains:

- 200 people.
- 180 students and 20 faculty members.
- 190 active and 10 inactive people.
- Five synthetic department groups.
- Four student years and two divisions.
- 100,000 attendance records across 250 attendance days.
- 50,000 entry-only visits.
- 45,000 completed entry-exit visits.
- 5,000 automatically closed visits.
- Historical department and academic-year snapshots.

Automatically closed visits have no exit timestamp and must be excluded from duration calculations.

The dataset is intended for dashboard development, analytics verification and initial performance testing.

It does not represent actual college attendance patterns.

## 12. Verify synthetic dataset counts

```bash
db_fresh_app <<'SQL'
SELECT
    (SELECT COUNT(*) FROM public.people) AS people,
    (SELECT COUNT(*) FROM public.visits) AS visits;
SQL
```

Expected: 200 people and 100,000 visits.

## 13. Default attendance settings

| Setting                     | Default     |
| --------------------------- | ----------- |
| scan_mode                   | entry_only  |
| duplicate_window_entry_only | 600 seconds |
| duplicate_window_entry_exit | 60 seconds  |
| close_time                  | 16:30 IST   |

The database stores timestamps in UTC. Attendance dates and reporting periods are interpreted using Asia/Kolkata.

The presence of these settings does not imply that the production kiosk or automatic closure job has been implemented.

## 14. Recovery verification

A populated synthetic database was independently backed up and restored during database foundation development.

Verified results:

- All 200 people and 100,000 visits recovered.
- All twelve application table fingerprints matched.
- Migration history matched.
- Complete sequence states matched.
- All 78 constraints validated.
- All 44 indexes valid and ready.
- Tested application privileges preserved.

The restored schema dump differed only in redundant Boolean expression parenthesization. The inspected expressions were logically equivalent.

This establishes development-level logical recovery verification, not production disaster recovery readiness.

Production backup encryption, offsite storage, credential recovery, retention policies and scheduled restoration exercises remain separate deployment requirements.

## 15. Stop test environments

```bash
source db/scripts/schema-test-helpers.sh
dc_schema stop postgres

source db/scripts/fresh-test-helpers.sh
dc_fresh stop postgres
```

Stopping containers preserves their database volumes.

Do not delete volumes or regenerate credentials for existing volumes without an explicitly authorized reset procedure.

Never use global Docker volume pruning as a database reset mechanism.

## 16. Troubleshooting

If a database is unhealthy, inspect the corresponding isolated project's logs:

```bash
dc_schema logs --tail 100 postgres
```

Or:

```bash
dc_fresh logs --tail 100 postgres
```

Check that the existing environment credentials match the database volume.

If integration tests refuse execution, verify:

- The correct Compose project is running.
- PostgreSQL is healthy.
- The database network is internal.
- No unexpected containers are attached.
- The expected environment file exists.
- Required migrations have been applied.

Do not bypass isolation checks to force test execution.

## 17. Remaining implementation dependencies

The database foundation does not yet include:

- Production PostgreSQL connection pooling.
- Production authentication repositories.
- Kiosk token authentication and credential provisioning.
- Transactional kiosk attendance service.
- Automatic visit closure job.
- Production analytics queries.
- Excel import and annual rollover services.
- Production backup scheduling and disaster recovery.

These components will be implemented and verified in subsequent development phases.

## Consolidated database verification

The consolidated database runner executes the PostgreSQL
functional and concurrency verification suites.

It requires the isolated schema-test environment and refuses
execution without explicit confirmation.

For a first-time schema-test setup:

    node db/scripts/create-test-env.js schema-test

Do not regenerate or overwrite an existing schema-test
environment file.

Start the isolated database:

    source db/scripts/schema-test-helpers.sh

    dc_schema up -d --no-deps \
      --wait --wait-timeout 120 postgres

Execute the consolidated runner:

    bash db/scripts/run-database-tests.sh --confirm-schema-test

The runner verifies:

- Docker project, database volume and network isolation.
- PostgreSQL health.
- Migration security preflight.
- Application migration execution.
- Migration idempotency.
- Four SQL functional suites.
- Four concurrency integration suites.
- Application fixture cleanup.
- Constraint and index validity.

The current suites contain 143 SQL functional assertions and
79 concurrency integration assertions.

The concurrency suites exercise reference database transactions.
They do not replace integration testing of production repositories.

The runner expects four application migrations and four default
settings. Update these expectations when the schema evolves.

After successful local testing, preserve the test database:

    dc_schema stop postgres

## GitHub Actions database verification

The PostgreSQL Functional and Concurrency Tests job uses a
fresh GitHub-hosted Ubuntu runner.

The workflow generates independent test credentials and starts
an isolated PostgreSQL instance.

It executes the same consolidated database runner used locally.

No production database credentials are required.

The CI cleanup step removes only the disposable test resources
created within the GitHub-hosted job.

Do not copy the CI volume deletion command into a local
development or production maintenance procedure.

Existing-volume upgrade verification is documented separately.
It is not currently executed by the database CI job.
