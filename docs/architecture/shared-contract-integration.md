# Shared contract integration

## Purpose and status

This document records proposed integration acceptance requirements and the published branch checkpoint inspected on 12 December 2026. It is not evidence that runtime integration is complete. Existing approved security and contribution policies take precedence. Unpublished work must be reviewed when available.

References: [Canonical contracts](../api/shared-contracts.md), [Security policy](../security.md), [Shared package](../../packages/shared/README.md), [Contribution policy](../../CONTRIBUTING.md).

## Published checkpoints

| Component           | Commit    | Status                               |
| ------------------- | --------- | ------------------------------------ |
| Main                | `fb211ad` | Database foundation PR #15 merged    |
| Dashboard PR #18    | `8cd6900` | Published checkpoint                 |
| Kiosk PR #14        | `db1e835` | Includes published dashboard history |
| Database foundation | `7156f91` | Historical foundation checkpoint     |

Main and both feature branches share merge base `9f0d607cd532e33c98a5609d5bb37daf3c7e8143`. Main versus kiosk divergence is 1/14; main versus dashboard is 1/2; dashboard versus kiosk is 0/12. The dashboard HEAD is an ancestor of kiosk HEAD. Kiosk changes 36 paths, dashboard 14, with 14 overlapping and 22 kiosk-only paths. No shared-package paths overlap between those two branches. Kiosk adds 78 lines to the shared entry point and 129 lines to its original kiosk test file. These counts do not establish identical content or actual merge conflicts.

Mahira reported local review fixes and 651 passing tests; Nachiket reported local synchronization and ongoing corrections. Neither report is independently verified at these published checkpoints.

## Ownership and acceptance requirements

The following 59 requirements are acceptance targets, not a count of confirmed defects. Owners coordinate cross-layer work; no assignment authorizes overwriting another contributor's branch.

### Mahira — kiosk

| ID     | Acceptance requirement                                                                                           |
| ------ | ---------------------------------------------------------------------------------------------------------------- |
| KIR-01 | Import canonical kiosk schemas; reconcile duplicate entry-point declarations and preserve useful original tests. |
| KIR-02 | Validate strict scan requests and use parsed data.                                                               |
| KIR-03 | Validate outcome-specific responses.                                                                             |
| KIR-04 | Exclude person information from INACTIVE_ID.                                                                     |
| KIR-05 | Render privacy-safe outcomes without assuming a person exists.                                                   |
| KIR-06 | Preserve the original scan instant and retry payload.                                                            |
| KIR-07 | Associate new queued scans with server-confirmed stable device UUIDs.                                            |
| KIR-08 | Scope retrieval, counts, claims, completion, rejection and recovery to the owner.                                |
| KIR-09 | Preserve ownership during same-device credential rotation.                                                       |
| KIR-10 | Isolate replacement devices.                                                                                     |
| KIR-11 | Implement approved legacy queue migration; proposed quarantine must not silently assign or delete records.       |
| KIR-12 | Prevent stale synchronization across device changes.                                                             |
| KIR-13 | Treat HTTP 425 as retryable rather than permanently rejecting solely on status.                                  |
| KIR-14 | Adopt canonical operational settings and preserve uppercase kiosk compatibility modes where required.            |
| KIR-15 | Verify composite idempotency behavior with API and database owners.                                              |
| KIR-16 | Verify scanner, browser, offline recovery and synchronization behavior.                                          |

Published incompatibilities include duplicate kiosk schemas, non-strict responses, inactive-person disclosure, unowned queue records and HTTP 425 classification. Variable fractional timestamp ordering is a compatibility risk; verify ordering if inputs are not fixed millisecond timestamps. Queue isolation is logical isolation, not protection against malicious same-origin scripts. Locally saved scans are not confirmed attendance. Duplicate-window attendance behavior requiring librarian approval remains unresolved.

### Nachiket — dashboard

| ID     | Acceptance requirement                                                                 |
| ------ | -------------------------------------------------------------------------------------- |
| DIR-01 | Reconcile application-local domain definitions with canonical imports.                 |
| DIR-02 | Adopt canonical people contracts.                                                      |
| DIR-03 | Adopt attendance record contracts.                                                     |
| DIR-04 | Adopt reporting filters.                                                               |
| DIR-05 | Use lowercase canonical domain values at contract boundaries.                          |
| DIR-06 | Use Asia/Kolkata reporting dates, not UTC date slicing.                                |
| DIR-07 | Use historical visit snapshots rather than current profile attributes.                 |
| DIR-08 | Preserve nullable duration semantics; do not substitute zero for unavailable duration. |
| DIR-09 | Enforce pagination limits and contextual checks.                                       |
| DIR-10 | Enforce the implemented 366-inclusive-day reporting limit.                             |
| DIR-11 | Apply contextual analytics validation at relevant boundaries.                          |
| DIR-12 | Preserve unique aggregation identities, including department/year/division tuples.     |
| DIR-13 | Adopt duration distribution where required by approved reporting scope.                |
| DIR-14 | Enforce reporting and export authorization on the server.                              |
| DIR-15 | Verify dashboard and API compatibility and integrated regression.                      |

Published incompatibilities include UTC date slicing, current-person attributes in historical aggregation and uppercase person types. Use the shared reporting-date utility or equivalent verified database timezone semantics. A timestamp at 18:30 UTC belongs to the following calendar day in India. Cursor syntax is not proof of cursor authenticity or filter binding. Duration statistics exclude entry-only, open and auto-closed visits; unavailable statistics remain null.

### Pragya — database

| ID      | Acceptance requirement                                                           |
| ------- | -------------------------------------------------------------------------------- |
| DBIR-01 | Verify identifier representations and database boundaries.                       |
| DBIR-02 | Verify department and division constraints.                                      |
| DBIR-03 | Preserve historical attendance snapshots.                                        |
| DBIR-04 | Preserve stable device UUIDs across credential rotation.                         |
| DBIR-05 | Preserve SHA-256 credential hash storage and secret exclusion.                   |
| DBIR-06 | Verify composite device_id and scan_id idempotency constraints.                  |
| DBIR-07 | Verify atomic attendance processing and idempotency persistence.                 |
| DBIR-08 | Verify concurrent replay and conflicting payload behavior.                       |
| DBIR-09 | Verify settings value constraints and transactional updates.                     |
| DBIR-10 | Verify reporting aggregation and IST boundaries.                                 |
| DBIR-11 | Verify duration classification and exclusions.                                   |
| DBIR-12 | Verify database privileges and audit persistence.                                |
| DBIR-13 | Complete reproducible legacy data preparation using synthetic fixtures.          |
| DBIR-14 | Complete applicable SQL regression verification in an approved test environment. |

The merged foundation already defines device UUIDs, token hash constraints, composite scan idempotency, settings constraints and privilege boundaries. Do not redesign migrations without an evidenced incompatibility. The historical 143 functional and 79 concurrency test results were not rerun in this documentation phase.

### Raj — architecture and security

| ID     | Acceptance requirement                                                                                  |
| ------ | ------------------------------------------------------------------------------------------------------- |
| AIR-01 | Maintain canonical shared package and public exports.                                                   |
| AIR-02 | Integrate trusted staff authentication.                                                                 |
| AIR-03 | Integrate trusted kiosk authentication.                                                                 |
| AIR-04 | Derive device identity from authenticated backend context.                                              |
| AIR-05 | Resolve secure provisioning and credential delivery without violating existing token disclosure policy. |
| AIR-06 | Implement authorized credential rotation and revocation with auditing.                                  |
| AIR-07 | Resolve settings field-level authorization while preserving librarian attendance mode permissions.      |
| AIR-08 | Resolve legacy queue retention, quarantine and recovery policy.                                         |
| AIR-09 | Resolve in-flight credential revocation behavior.                                                       |
| AIR-10 | Verify route-level authentication and authorization.                                                    |
| AIR-11 | Verify security logging, sanitization and audit persistence.                                            |
| AIR-12 | Coordinate feature branch compatibility and independent review.                                         |
| AIR-13 | Verify integrated application security and failure recovery.                                            |
| AIR-14 | Complete infrastructure and deployment verification.                                                    |

The proposed GET /api/kiosk/me endpoint is not an implemented route merely because its response schema exists. Settings full-object replacement requires authorization and lost-update policy resolution. Shared validation cannot authenticate callers, guarantee transaction commits or establish production readiness.

## Integration sequence

Recommended sequence at the inspected checkpoints:

1. Complete shared documentation and regression, publish the shared-contract PR, obtain independent approval and merge through protected main.
2. Nachiket synchronizes PR #18 with current main, reconciles contracts and review findings, runs applicable checks and obtains approval before merging.
3. Mahira synchronizes PR #14 with updated main, reconciles inherited dashboard changes and duplicate kiosk contracts, runs applicable checks and obtains approval before merging.
4. Complete coordinated runtime authentication, database, attendance, reporting, browser and deployment verification.

Independent work may proceed in parallel. Recheck remote heads and actual diffs before each integration. Squash merges do not preserve original feature commit ancestry; compare resulting content, not ancestry alone. Do not blindly resolve conflicts using ours/theirs, discard original tests, force-push, or modify another owner's branch. If inherited dashboard changes cannot be safely reconciled, coordinate an explicit branch recovery plan with the owner before proceeding.

## Verification and handoff

Each owner reports the exact tested commit, changed paths, remaining limitations and test results. Use canonical package imports, build shared before consuming it, validate untrusted inputs and explicitly project permitted response fields. Apply relevant contextual schemas. Run shared and application builds, typecheck, lint, formatting and tests; follow the contribution policy for dependency audit and independent approval. Runtime tests must cover authorization, privacy, retries, concurrency, failures and recovery as applicable. Use synthetic data and approved test environments. Do not run production database operations as part of documentation verification.

Historical shared checkpoint: 128 runtime exports, 110 validation schemas including 14 contextual schemas, 4501 shared tests across 30 files, and 5027 repository tests across 55 files. These results do not certify integrated runtime behavior.

## PR #19 independent review integration requirements

These supplementary requirements implement the agreed review
clarifications without replacing or renumbering existing integration
requirements.

The shared package correction does not establish production consumer,
backend aggregation, or database runtime acceptance.

### Kiosk integration

#### REV19-KIR01: Canonical comparator consumption

**Owner:** Kiosk frontend.

Consume `compareUtcTimestamps` exclusively through the canonical
`@xie-library/shared` package root.

Do not introduce a duplicate comparator or use unsupported deep imports.

**Acceptance evidence:**

- The kiosk consumer builds against the corrected shared package.
- Queue ordering uses the canonical comparator.
- No duplicate timestamp comparison implementation is introduced.
- The integration commit identifies the shared contract revision used.

#### REV19-KIR02: Persisted timestamp validation

**Owner:** Kiosk frontend.

Validate persisted timestamps against the canonical UTC timestamp
schema before chronological ordering.

Validation must include single-record queues.

Invalid comparison results must not be interpreted as equal timestamps.

Invalid persisted records must follow the established queue recovery
or quarantine policy. They must not be silently deleted, reassigned,
or transmitted as valid scans.

**Acceptance evidence:**

- Invalid single-record and multi-record queue tests.
- Explicit handling of nullable comparison results.
- Verification that invalid records cannot bypass validation.
- Verification that recovery preserves queue ownership boundaries.

#### REV19-KIR03: Deterministic chronological ordering

**Owner:** Kiosk frontend, coordinated with the architecture owner.

Order valid queue records chronologically using the canonical
precision-aware comparator.

Equivalent instants require a deterministic secondary ordering policy.

The identifier-based secondary ordering demonstrated by the shared
consumer regression suite is illustrative, not a production FIFO
decision.

If true insertion-order FIFO behavior is required, establish an
appropriate persistent ordering mechanism before production acceptance.

**Acceptance evidence:**

- Whole-second and fractional timestamp ordering.
- Equivalent fractional representation handling.
- Sub-millisecond chronological ordering.
- Deterministic ordering across queue reloads.
- Documented and agreed production tie-breaking policy.

#### REV19-KIR04: Original retry payload preservation

**Owner:** Kiosk frontend.

Preserve the original `scanId`, `barcode`, and `scannedAt` values
through queue persistence, chronological ordering, synchronization,
and retry operations.

Timestamp comparison must not normalize or rewrite the stored
timestamp representation.

Retries must not generate replacement scan identifiers or transfer
records between device owners.

Existing device ownership and idempotency requirements remain
applicable.

**Acceptance evidence:**

- Original payload equality across repeated retry attempts.
- Original timestamp representation preserved after queue ordering.
- Original scan identifier preserved across reload and recovery.
- Device ownership preserved throughout retry operations.

#### REV19-KIR05: Production queue regression coverage

**Owner:** Kiosk frontend.

Verify the actual production queue implementation independently of
the synthetic shared consumer regression suite.

Coverage must include chronological ordering, equivalent instants,
invalid persisted records, original payload preservation, reload
behavior, retry behavior, and device ownership isolation.

Where supported by the implementation, verify relevant concurrency,
claim recovery, and synchronization behavior.

**Acceptance evidence:** Passing kiosk-specific integration and
regression tests, with the tested commit and test results recorded.

### API and backend integration

#### REV19-AIR01: Eligible duration aggregation

**Owner:** Backend, coordinated with the database owner.

Calculate average duration exclusively from eligible completed
entry-exit visits.

Exclude entry-only, open, and automatically closed visits.

Apply the relevant reporting filters to the eligible visit population
using the established historical visit snapshot semantics.

The existing analytics summary response structure remains unchanged.

**Acceptance evidence:**

- A mixed visit population containing eligible and excluded visits.
- Verification of the exact eligible visit population.
- Verification of the resulting average duration.
- Verification that reporting filters do not introduce excluded visits.

#### REV19-AIR02: Nullable average duration invariant

**Owner:** Backend, coordinated with the database owner.

Return `null` for `averageDurationMinutes` when no eligible completed
visits exist, regardless of the total visit count.

When eligible completed visits exist, return the calculated finite,
nonnegative average.

A valid zero-duration average must remain distinguishable from an
unavailable average.

**Acceptance evidence:**

- Empty reporting population returns null.
- Entry-only population returns null.
- Open-only population returns null.
- Automatically closed-only population returns null.
- Mixed excluded-only population returns null.
- Eligible completed population returns the correct average.
- Eligible zero-duration population returns zero rather than null.

#### REV19-AIR03: IST hourly aggregation

**Owner:** Backend, coordinated with the database owner.

Calculate hourly analytics buckets using the `Asia/Kolkata` reporting
timezone and the established reporting date semantics.

Do not derive reporting hour buckets directly from UTC hour values.

Preserve the canonical hourly response structure.

**Acceptance evidence:**

- Correct conversion of UTC timestamps into local reporting hours.
- Correct handling of the local midnight boundary.
- Correct reporting date and hour association.
- All 24 hourly buckets returned in canonical order.
- Reporting filters applied consistently with local date boundaries.

#### REV19-AIR04: People search validation

**Owner:** Backend.

Enforce the canonical people search query schema, including the
existing minimum of two characters after trimming.

Preserve existing pagination, authorization, and input validation
requirements.

**Acceptance evidence:**

- Empty and whitespace-only queries rejected.
- One-character trimmed queries rejected.
- Valid two-character queries accepted by request validation.
- Existing maximum query length enforced.
- Search authorization and pagination requirements preserved.

Operational search performance remains a separate runtime
verification responsibility.

### Dashboard integration

#### REV19-DIR01: Nullable duration presentation

**Owner:** Dashboard frontend.

Preserve the distinction between unavailable average duration and
a valid numeric zero.

Do not substitute zero for a null average duration in dashboard
calculations, visualizations, or exports.

Use the dedicated duration analytics response when completed visit
counts are required.

**Acceptance evidence:**

- Null average duration presented as unavailable.
- Valid zero-duration average presented as a numeric value.
- Positive duration values presented correctly.
- Reports and exports preserve the same semantic distinction.

#### REV19-DIR02: Reporting and search compatibility

**Owner:** Dashboard frontend.

Consume hourly analytics as `Asia/Kolkata` local reporting hours.

Preserve canonical reporting date semantics and avoid applying a
second timezone conversion to already aggregated hour values.

Respect the existing people search minimum and maximum query lengths.

Preserve historical visit snapshot semantics and existing pagination
requirements.

**Acceptance evidence:**

- Hour labels correspond to canonical local reporting buckets.
- Reporting date boundaries are presented consistently.
- People search input validation matches the shared contract.
- Historical visit information and pagination remain compatible.

### Database integration

#### REV19-DBIR01: Timestamp precision compatibility

**Owner:** Backend and database integration owners.

Verify the relationship between accepted UTC timestamp precision,
database timestamp storage, database driver conversion, and
idempotency behavior.

The shared comparator preserves accepted fractional precision.
This does not establish that every accepted representation can be
stored or retrieved without precision loss by the database runtime.

Do not silently normalize original kiosk retry payloads or change
database migrations solely to satisfy the shared comparator export.

Establish and document the runtime precision policy before production
acceptance.

**Acceptance evidence:**

- Database storage and retrieval precision characterized.
- Driver conversion behavior characterized.
- Equivalent instant handling verified.
- Sub-millisecond and finer precision cases evaluated.
- Idempotency behavior verified against the agreed precision policy.
- Any unavoidable precision limitation explicitly documented.

### Integration sequencing and evidence

The corrected shared package revision must be identified before
dependent consumer integration.

Production acceptance requires component-specific implementation,
regression evidence, and independent review.

The existing shared regression results establish shared package
behavior only. They do not establish actual IndexedDB queue behavior,
backend duration aggregation, reporting timezone correctness,
database timestamp round-trip precision, or dashboard presentation.

The supplementary requirements above remain open until their
respective implementation and acceptance evidence is verified.

Existing device ownership, authentication, authorization, privacy,
historical snapshot, pagination, and idempotency requirements remain
in force.

These records do not authorize database migration changes, teammate
branch modifications, or deployment.
