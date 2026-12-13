# LIM-07 — Candidate Operational Attendance Policy

Status: PROPOSED — NOT APPROVED

Owners:

- Raj
- Librarian stakeholders

## 1. Existing authoritative constraints

- Device identity comes from authenticated server context.
- Identical device-scoped scan requests replay stored responses.
- Conflicting payloads cannot replace accepted requests.
- Unknown identifiers return INVALID_ID.
- Inactive identifiers return INACTIVE_ID.
- Unknown and inactive identifiers disclose no person details.
- Successful entry returns WELCOME and ENTRY.
- Successful exit returns GOODBYE and EXIT.
- ALREADY_LOGGED does not contain an attendance action.
- Responses preserve the original scan instant.
- Entry-only visits contain no exit or automatic closure.
- Exit cannot precede entry.
- Automatically closed visits do not contribute to completed
  visit duration statistics.
- Historical academic attributes remain preserved.

## 2. Proposed entry-only behavior

- First eligible scan creates an entry-only visit.
- A subsequent scan inside the configured duplicate window
  returns ALREADY_LOGGED without creating another visit.
- A subsequent eligible scan at or beyond the duplicate window
  creates another entry-only visit.
- Duplicate window is measured from the latest relevant
  attendance event, not from HTTP receipt time.

## 3. Proposed entry-exit behavior

- With no open visit, an eligible scan creates an open visit.
- With an open visit, a subsequent eligible scan records exit.
- Scans inside the configured duplicate window do not
  automatically toggle attendance state.
- Candidate behavior inside the window: ALREADY_LOGGED.
- Exact duplicate-window boundary is eligible for transition.
- After a completed visit, a new eligible scan may create entry.

## 4. Unresolved librarian approval requirements

- Whether exit inside the duplicate window can be authorized.
- Who may authorize an early exit.
- Whether authorization requires a separate staff action.
- Whether duplicate suppression applies across reporting days.
- Whether entry is permitted after library closing time.
- How visits spanning closing time or midnight are handled.
- How attendance mode changes affect existing open visits.
- Whether first name can be derived from the stored full name.

## 5. Proposed offline and chronology behavior

- Original scannedAt is the attendance event timestamp.
- Server receivedAt is not a replacement for scannedAt.
- Previously accepted identical scans replay before policy
  evaluation.
- New scans that precede relevant committed attendance state
  must not silently rewrite attendance history.
- Retryable chronology failures must not create permanent
  idempotency records.
- HTTP 425 classification and retry behavior must be aligned
  with the kiosk synchronization implementation.
- Future timestamp tolerance requires explicit approval.

## 6. Proposed automatic closure behavior

- Use the Asia/Kolkata reporting timezone.
- Use the configured library closing time.
- Automatically close eligible open entry-exit visits only.
- Preserve exitAt as null for automatically closed visits.
- Do not invent a measured exit timestamp.
- Automatic closure must coordinate with person-level
  attendance locking.
- Scheduler ownership, missed-run recovery and eligibility
  rules require separate implementation and acceptance.

## 7. Production activation gate

Do not activate the candidate policy until:

- Stakeholder decisions are recorded.
- Boundary and chronology tests pass.
- Live entry, exit and rollback acceptance passes.
- Cross-device attendance concurrency passes.
- Offline synchronization behavior is verified.
- Automatic closure requirements are resolved.
- Production integration is reviewed.

Until then, retain the existing unapproved active-person policy.

## 8. Implementation and verification boundary

The candidate operational policy is implemented separately
from the production runtime.

The production runtime continues to use the identifier policy
with an unapproved active-person policy.

Unknown and inactive identifiers can receive canonical
responses. Active-person attendance mutations remain disabled
until the operational activation gate is satisfied.

The candidate is exercised through unit tests, processing
service integration tests and isolated PostgreSQL acceptance.

The live candidate suite substitutes entry-exit mode through
a test-only transaction adapter. Persistent database settings
are not changed by this substitution.

This does not establish production acceptance of:

- Settings administration or mode transitions.
- Early exit authorization.
- Automatic closure scheduling.
- Offline chronology reconciliation.
- Future timestamp tolerance.
- Display-name derivation.
- Production operational activation.

The attendance delivery pull request must not be interpreted
as stakeholder approval of the candidate policy.
