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
