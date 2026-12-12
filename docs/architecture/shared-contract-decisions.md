# Shared contract decisions and limitations

## Purpose and status

Checkpoint: shared-contract implementation through Step 183, based on `fb211ad`. This register records implemented choices, established requirements, proposed policies and unresolved runtime obligations. Implementation and passing tests do not imply stakeholder approval or production readiness.

Related documents: [Contract reference](../api/shared-contracts.md), [Security](../security.md), [Integration](shared-contract-integration.md), [Shared package](../../packages/shared/README.md).

## Architectural decisions

| ID     | Status                      | Decision and rationale                                                                                                                                                                      |
| ------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ADR-01 | Implemented                 | Use the shared package as the canonical runtime validation and TypeScript boundary to reduce duplicate definitions.                                                                         |
| ADR-02 | Implemented                 | Export public contracts through the package root; keep contextual helper implementations internal.                                                                                          |
| ADR-03 | Implemented                 | Validate untrusted data at runtime; use strict new domain objects to reject unexpected fields. Existing foundation schemas retain their behavior.                                           |
| ADR-04 | Implemented                 | Use UTC timestamps for instants and Asia/Kolkata calendar dates for reporting to avoid host timezone dependence.                                                                            |
| ADR-05 | Implemented                 | Compare timestamp fractions without millisecond truncation to preserve ordering and equality.                                                                                               |
| ADR-06 | Implemented                 | Represent visit identifiers as decimal strings bounded by PostgreSQL signed bigint capacity to avoid JavaScript numeric precision loss.                                                     |
| ADR-07 | Implemented                 | Use lowercase canonical domain values while retaining uppercase kiosk compatibility modes.                                                                                                  |
| ADR-08 | Implemented                 | Centralize department, division and academic year validation; historical visit attributes remain distinct from current profiles.                                                            |
| ADR-09 | Implemented choice          | Use page size 50 by default and maximum 100; cursor syntax is not cursor authentication.                                                                                                    |
| ADR-10 | Implemented choice          | Limit reporting filters to 366 inclusive calendar days; general date ranges remain unrestricted. Performance and stakeholder approval are not established.                                  |
| ADR-11 | Implemented                 | Use contextual exchange schemas to check request-response relationships without implying persistence or authorization.                                                                      |
| ADR-12 | Implemented choice          | Compare normalized identifiers and filter values case-sensitively; database collation compatibility remains to be verified.                                                                 |
| ADR-13 | Implemented                 | Preserve null for unavailable duration statistics; exclude entry-only, open and auto-closed visits from completed duration calculations.                                                    |
| ADR-14 | Implemented choice          | Use six ordered duration buckets: under_15, 15_to_30, 30_to_60, 60_to_120, 120_to_240, 240_plus. Lower bounds are inclusive, upper bounds exclusive. Product approval remains outstanding.  |
| ADR-15 | Implemented                 | Validate analytics counts, unique aggregation identities and applicable contextual filters to reject inconsistent responses.                                                                |
| ADR-16 | Implemented choice          | Model settings updates as complete objects and validate response equality. Route design, permissions and concurrency remain unresolved.                                                     |
| ADR-17 | Implemented choice          | Restrict kiosk display person data to firstName and department; omit person details from INVALID_ID and INACTIVE_ID. Consumer compatibility remains pending.                                |
| ADR-18 | Implemented                 | Preserve the original scan instant in kiosk request-response exchanges, including equivalent fractional timestamp representations.                                                          |
| ADR-19 | Established requirement     | Keep staff and kiosk authentication separate; backend authenticated context determines device identity.                                                                                     |
| ADR-20 | Established requirement     | Use random 32-byte kiosk credentials, canonical unpadded Base64URL representation and SHA-256 hash storage; do not expose credentials in public responses.                                  |
| ADR-21 | Implemented choice          | Validate device names by Unicode code point count and reject NUL and unpaired surrogates; JavaScript trimming differs from PostgreSQL btrim.                                                |
| ADR-22 | Proposed                    | Preserve stable device UUID during credential rotation; replacement devices receive distinct identities and isolated queues. Runtime enforcement is pending.                                |
| ADR-23 | Proposed                    | Quarantine legacy queue records without proven ownership; do not silently assign or delete them.                                                                                            |
| ADR-24 | Established database design | Use (device_id, scan_id) as the composite idempotency identity; atomic processing and replay remain runtime obligations.                                                                    |
| ADR-25 | Proposed                    | Use GET /api/kiosk/me to return server-confirmed device identity without credentials; endpoint registration is not established.                                                             |
| ADR-26 | Proposed                    | Merge canonical contracts first, dashboard PR #18 next and kiosk PR #14 afterward, subject to independent review and refreshed branch checks. Squash merges require content reconciliation. |
| ADR-27 | Implemented choice          | Maintain a source appendix in the contract reference for exact validation details; update it when source changes and audit for drift.                                                       |

## Runtime limitations and open decisions

| ID     | Owner or coordination          | Outstanding obligation                                                                                                                                                            |
| ------ | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LIM-01 | Raj                            | Complete trusted staff and kiosk authentication, route authorization and credential lifecycle enforcement.                                                                        |
| LIM-02 | Raj                            | Resolve secure provisioning and delivery without violating the existing prohibition on JSON authentication tokens.                                                                |
| LIM-03 | Raj                            | Resolve in-flight request behavior during rotation or revocation and verify audit atomicity.                                                                                      |
| LIM-04 | Raj and Mahira                 | Establish server-confirmed queue ownership, owner-scoped operations and stale synchronization protection. Browser isolation is not protection from same-origin malicious scripts. |
| LIM-05 | Raj and Mahira                 | Approve legacy queue quarantine, retention and authorized recovery policy before migration.                                                                                       |
| LIM-06 | Mahira and Pragya              | Verify atomic attendance effects, conflicting payload handling, concurrent replay and retry preservation.                                                                         |
| LIM-07 | Raj and librarian stakeholders | Resolve duplicate-window exit approval and operational attendance behavior.                                                                                                       |
| LIM-08 | Raj and librarian stakeholders | Resolve settings field-level authorization while preserving librarian attendance mode management; decide route design and lost-update prevention.                                 |
| LIM-09 | Nachiket and Pragya            | Verify historical reporting, IST boundaries, duration aggregation, authorization and exports against actual persistence.                                                          |
| LIM-10 | Raj and Pragya                 | Verify database collation, whitespace and text compatibility; assess NUL handling in database-bound strings rather than assuming compatibility.                                   |
| LIM-11 | Raj and Nachiket               | Approve reporting range, pagination and duration histogram policies; benchmark representative workloads.                                                                          |
| LIM-12 | Raj and Nachiket               | Implement cursor authenticity and filter binding; contextual validation does not prove sorting, search ranking or completeness.                                                   |
| LIM-13 | Mahira                         | Verify HTTP 425 retry handling, variable-precision timestamp ordering and interrupted synchronization behavior.                                                                   |
| LIM-14 | Mahira                         | Verify browser compatibility, physical scanner operation and throughput acceptance.                                                                                               |
| LIM-15 | Pragya                         | Complete reproducible legacy preparation and applicable PostgreSQL functional and concurrency regression.                                                                         |
| LIM-16 | Raj                            | Verify production security logging, deployment, infrastructure and operational readiness.                                                                                         |
| LIM-17 | All owners                     | Reconcile duplicate schemas and preserve useful teammate tests; unpublished work remains unverified.                                                                              |
| LIM-18 | Raj                            | Keep source appendix and historical verification counts accurate; rerun audits after contract changes.                                                                            |

## Verification evidence

Historical Step 183 baseline: 128 public runtime exports, 110 validation schemas, 14 contextual schemas, 4501 shared tests across 30 files and 5027 repository tests across 55 files. Device token format parity: 8087 comparisons. These results establish shared validation behavior, not integrated runtime security or production readiness. The previously recorded SQL baseline of 143 functional and 79 concurrency tests was not rerun in the documentation phase.

## Change control

Implemented choices without explicit stakeholder approval remain reviewable. Proposed policies are not approved decisions. Resolve open policies with the affected owners before runtime implementation, record approval and evidence, and update the canonical reference, security documentation and tests together. Do not change database migrations or teammate branches merely to satisfy this register. Independent review and protected-main quality gates remain mandatory.
