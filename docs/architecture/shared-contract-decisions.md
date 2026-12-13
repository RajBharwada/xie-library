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

## PR #19 independent review decisions

These decisions supplement the existing architectural decision and
limitation records. Existing identifiers and historical verification
evidence remain unchanged.

### REV19-D01: Canonical timestamp comparison

**Decision:** Retain the existing UTC timestamp schema and expose the
existing precision-aware `compareUtcTimestamps` implementation through
the canonical shared package root.

**Rationale:** Accepted timestamps can contain variable fractional
precision. Raw string ordering and millisecond-only conversions cannot
correctly distinguish every accepted chronological representation.

**Consequences:**

- No timestamp schema change is introduced.
- No duplicate comparison implementation is introduced.
- Equivalent fractional representations compare equally.
- Invalid operands produce a nullable comparison result.
- Consumers must explicitly handle invalid comparison results.
- Existing timestamp representations must remain unchanged during retries.

**Verification:** Public export identity, existing timestamp comparison
tests, attendance precision tests, and synthetic consumer ordering
regression tests.

**Remaining limitation:** Database storage precision and production
consumer behavior require separate runtime verification.

### REV19-D02: Deterministic kiosk queue ordering

**Decision:** The kiosk queue must use chronological timestamp comparison
through the canonical shared package.

Equivalent instants require a deterministic secondary ordering policy.

The synthetic regression suite demonstrates identifier-based secondary
ordering. This example does not establish the production queue's
insertion-order policy.

**Rationale:** Chronological correctness and deterministic processing
order are distinct requirements. Equivalent timestamps alone cannot
establish first-in-first-out insertion semantics.

**Consequences:**

- Original scan identifiers, barcodes, and timestamps must be preserved.
- Persisted timestamps must be validated before ordering.
- Invalid records must not be silently treated as equivalent timestamps.
- Production queue ordering and recovery behavior require kiosk-specific
  integration tests.
- A persistent insertion sequence may be considered if true FIFO
  semantics are required.

**Remaining limitation:** The final production tie-breaking mechanism
must be coordinated with the kiosk owner during integration.

### REV19-D03: Analytics summary duration responsibility

**Decision:** Retain the existing analytics summary response structure
without introducing a completed visit count.

The backend aggregation layer is responsible for calculating average
duration exclusively from eligible completed entry-exit visits.

Entry-only, open, and automatically closed visits must be excluded.

When no eligible completed visits exist, the average duration must be
null, regardless of the total visit count.

**Rationale:** The standalone summary schema cannot establish the
eligibility of the underlying visit population from its response fields.

Adding a completed visit count solely for this purpose would expand the
public response structure without removing the backend's responsibility
for correct aggregation.

**Consequences:**

- Existing summary request and response schemas remain unchanged.
- The dedicated duration analytics contract retains its completed visit
  counts and observable duration invariants.
- Dashboard consumers must preserve nullable duration semantics.
- Backend aggregation and integration tests must verify the eligible
  visit population.

**Remaining limitation:** Shared schema verification does not establish
database aggregation correctness.

### REV19-D04: Existing reporting and search semantics

The reporting timezone remains `Asia/Kolkata`, including hourly
analytics bucket calculations.

People search retains its existing minimum query length of two
characters after trimming.

These clarifications preserve the existing contracts. Correct backend
aggregation, search performance, and consumer behavior remain subject
to runtime verification.

### Review and implementation boundary

The timestamp comparator export is a shared package implementation
change. The analytics duration decision is an integration responsibility,
not a summary schema modification.

Synthetic consumer tests do not constitute production kiosk queue
acceptance.

These records do not constitute formal independent PR approval,
production deployment approval, or completed runtime integration.
