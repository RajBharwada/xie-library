# Core management acceptance runbook

## Purpose

The core management acceptance harness verifies repository
behavior and authenticated HTTP behavior against an isolated
PostgreSQL schema-test environment.

It must never be executed against production, development
or shared application databases.

## Prerequisites

- A trusted local repository worktree.
- Installed repository dependencies.
- The isolated schema-test PostgreSQL environment.
- The expected five database migrations.
- Four persisted library settings records.
- Empty application tables before acceptance.
- A private `.env.schema-test` file.
- A private worktree `tmp` directory.
- A private and empty schema-test Docker configuration directory.
- A provenance-labelled core management acceptance image.

Use the existing database infrastructure and testing runbooks
to prepare the isolated environment.

Do not print, commit or transfer database credentials.

## Target verification

From the repository root, execute:

    node db/scripts/verify-schema-test-target.js

The verifier must confirm the isolated schema-test target
before acceptance is attempted.

The harness pins the database container identity and verifies
the target throughout execution.

## Runtime image provenance

The acceptance image reference is:

    xie-library-schema-test-core-management-api:latest

Generate the current runtime source manifest with:

    node db/scripts/core-runtime-source-manifest.js

The runtime image must be built from the exact current runtime
source inputs using `deploy/docker/api.Dockerfile`.

The build context must exclude credentials, local environment
files, temporary evidence and machine-specific dependencies.

Use a separate Docker build configuration rather than the
private schema-test execution configuration.

The runtime image requires the following provenance labels:

- `org.xie.library.core.source-sha256`
- `org.xie.library.core.manifest-version`

The source digest must match the current manifest digest.
The manifest version for this implementation is 1.

The acceptance harness resolves the image to its immutable
image identifier before execution.

A stale image is rejected before fixture execution.

Preserve previous acceptance images under distinct references
before replacing the dedicated acceptance image tag.

These local provenance labels are not cryptographically
signed supply-chain attestations.

## Acceptance commands

Repository acceptance:

    npm run test:integration:core

Expected checks: 29.

Authenticated HTTP acceptance:

    npm run test:integration:core:http

Expected checks: 32.

Combined sequential acceptance:

    npm run test:integration:core:all

Expected total: 61 checks.

The combined command stops if repository acceptance fails.

## Concurrency protection

The core acceptance orchestrator acquires a cooperative
exclusive lock in the common Git directory.

The lock filename is `xie-schema-test.lock`.

The lock remains held through fixture execution, database
restoration and evidence recording.

Do not remove or replace the lock file to bypass contention.

Other database runners that do not participate in this lock
must remain idle throughout acceptance.

## Fixture lifecycle

Repository acceptance uses transaction-scoped synthetic
fixtures and verifies rollback.

Authenticated HTTP acceptance uses owned synthetic fixtures
that exercise actual authentication and database-backed
HTTP behavior.

The HTTP harness performs ownership-scoped cleanup after
execution.

Cleanup is also attempted on handled abnormal exits.

An interrupted process or infrastructure failure can still
require manual investigation.

Never substitute broad table truncation or database reset
for the ownership-scoped cleanup procedure.

## Foundation verification

Before execution, the harness records:

- Applied migrations.
- Persisted settings.
- Application table counts.
- Pinned database container identity.
- Immutable runtime image identity.
- Runtime source manifest and digest.

The foundation must contain the expected migrations,
four settings records and empty application tables.

After execution, the foundation is compared with its
pre-execution state.

Sequence advancement is explicitly excluded from this
comparison.

Foundation restoration is not a claim of byte-for-byte
database equivalence.

## Acceptance evidence

Each execution creates a private evidence directory matching:

    tmp/core-management-live.*

The evidence includes execution logs, source checksums,
foundation snapshots, runtime provenance and execution status.

Successful execution produces:

    CORE_DATABASE_FOUNDATION_RESTORED
    CORE_PERMANENT_ACCEPTANCE_PASSED

The acceptance record must report:

    VERDICT_EXIT_STATUS=0
    RUNNER_EXIT_STATUS=0
    CLEANUP_EXIT_STATUS=0
    DATABASE_FOUNDATION=RESTORED

The numbered checks must match the expected count exactly.

Verify the sealed evidence using:

    sha256sum -c acceptance-checksums.sha256

Run this command from the corresponding evidence directory.

Source checksums additionally reference the source files used
during execution. Later source modifications may invalidate
those comparisons without invalidating the original execution
record.

Evidence is local and must not be committed indiscriminately.

## Failure handling

If the runtime image provenance is rejected, rebuild the
acceptance image from the current verified source inputs.

If the shared lock is busy, wait for the existing operation
to finish.

If the target verifier rejects the database, stop immediately.

If fixture cleanup or foundation restoration fails, stop.
Do not rerun acceptance until the database state has been
investigated and safely reconciled.

Preserve failed execution evidence.

Do not delete previous evidence to make a subsequent run
appear successful.

## Publication requirements

Publication requires:

- Passing standard application tests.
- Passing TypeScript checks.
- Passing ESLint and Prettier checks.
- Passing production build.
- Passing repository acceptance.
- Passing authenticated HTTP acceptance.
- Verified database foundation restoration.
- Verified runtime source provenance.
- Review of the exact publication candidate.
- Explicit authorization for Git publication operations.

Local acceptance does not replace independent code review
or hosted CI verification.

Acceptance does not authorize production deployment or
operational attendance activation under LIM-07.
