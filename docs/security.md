# XIE Library Attendance System — Security Architecture

## 1. Purpose

This document defines the authentication, authorization, credential
management and security integration requirements for the application.

Security ownership: Raj Bharwada.

## 2. Authentication Architecture

The application supports two independent authentication mechanisms:

- Staff authentication using email OTP, server-side sessions and TOTP.
- Kiosk device authentication using randomly generated device tokens.

Students do not have application login accounts.

Staff credentials cannot authenticate kiosk requests.
Kiosk credentials cannot authenticate staff requests.

## 3. Staff Roles

| Role      | Responsibilities                                     |
| --------- | ---------------------------------------------------- |
| faculty   | Analytics, attendance records and authorized exports |
| librarian | Faculty permissions and attendance mode management   |
| admin     | Staff permissions and administrative operations      |

Administrators and librarians require TOTP verification.

Authorization must always be enforced by the backend.

## 4. Email OTP

- Six numeric digits.
- Cryptographically secure random generation.
- Validity period: 10 minutes.
- Maximum verification attempts: 5.
- Storage: HMAC-SHA-256.
- OTP hashes are bound to the normalized email address.
- OTP verification and consumption must be atomic.
- Successfully consumed OTPs cannot be reused.
- Superseded OTPs must be invalidated.
- OTP request responses must not reveal account eligibility.
- OTP issuance and verification must be rate limited.

## 5. Staff Sessions

- Opaque random tokens containing 256 bits of entropy.
- Base64URL encoding.
- Raw tokens must never be stored in the database.
- Database storage uses SHA-256 token hashes.
- Idle timeout: 30 minutes.
- Absolute lifetime: 12 hours.
- Session cookie: xie_session.
- HttpOnly: enabled.
- Secure: required in production.
- SameSite: Strict.
- Sessions must support immediate revocation.
- Staff account status and permissions must be validated.
- Expired sessions must never be revived.

## 6. TOTP

- Required for administrators and librarians.
- Six-digit authenticator codes.
- Time step: 30 seconds.
- Allowed adjacent time steps: 1.
- Challenge validity: 5 minutes.
- Maximum challenge attempts: 5.
- Challenge cookie: xie_totp_challenge.
- Pending challenges do not grant authenticated access.
- Successfully verified codes must not be replayable.

TOTP secrets are encrypted using AES-256-GCM.

Encrypted storage format:

    v1:<iv>:<authentication-tag>:<ciphertext>

The initialization vector contains 12 random bytes.
The authentication tag contains 16 bytes.

Additional authenticated data must bind the encrypted secret
to the corresponding staff account.

Recommended context:

    staff-totp:<staff-uuid>

## 7. Kiosk Authentication

- Random device tokens containing 256 bits of entropy.
- Base64URL encoding.
- Database storage uses SHA-256 token hashes.
- Credential header: x-kiosk-token.
- Invalid or revoked devices must be rejected.
- Device credentials must never appear in application logs.
- Device credentials must be transmitted over HTTPS in production.
- Device credentials must not be embedded in source code or builds.

Kiosk credentials authorize only explicitly designated kiosk routes.

## 8. Authentication Endpoints

| Method | Endpoint               |
| ------ | ---------------------- |
| POST   | /api/auth/request-code |
| POST   | /api/auth/verify-code  |
| POST   | /api/auth/totp         |
| GET    | /api/auth/me           |
| POST   | /api/auth/logout       |

Shared request and response schemas are available from:

    @xie-library/shared

Source location:

    packages/shared/src/auth/contracts.ts

Authentication tokens must not be returned in JSON responses.

## 9. Request Authentication Context

The Fastify request authentication context supports:

- anonymous
- staff
- kiosk

The context is available through:

    request.auth

Staff context includes:

- Public staff profile.
- Hashed session identifier.

Kiosk context includes:

- Device ID.
- Device name.

The context must be established by trusted backend middleware.

Client-supplied identity headers must never be trusted.

## 10. Authorization Middleware

Middleware location:

    apps/api/src/middleware/authorization.ts

Available functions:

- requireStaff(request)
- requireRole(...allowedRoles)
- requireKiosk(request)
- requireKioskAuth(request, reply)

Analytics routes:

    preHandler: requireRole('faculty', 'librarian', 'admin')

Librarian operations:

    preHandler: requireRole('librarian', 'admin')

Administrator operations:

    preHandler: requireRole('admin')

Kiosk routes:

    preHandler: requireKioskAuth

Authentication failures return HTTP 401.
Authenticated identities lacking permission receive HTTP 403.

## 11. Repository Interfaces

Authentication repository interfaces are located in:

    apps/api/src/auth/repositories/

Interfaces:

- StaffRepository
- SessionRepository
- OtpRepository
- KioskDeviceRepository

Repository implementations must use parameterized SQL.

OTP consumption must be atomic.

Session activity updates must validate absolute expiry and idle expiry.

Kiosk activity updates must validate device status and token hash.

Repository interfaces allow independent service development using
synthetic test implementations before PostgreSQL integration.

## 12. Environment Secrets

Required authentication secrets:

- SESSION_SECRET
- OTP_HMAC_SECRET
- TOTP_ENC_KEY

Each secret must contain 32 independently generated random bytes,
represented as 64 hexadecimal characters.

Secrets must never be committed to Git.

The .env.example file must contain empty values or safe placeholders.

The local .env file must be excluded from version control.

Authentication-enabled application startup must reject invalid
or missing required secrets.

## 13. Logging and Auditing

Never log:

- Raw session tokens.
- Kiosk device tokens.
- OTP codes.
- TOTP codes or secrets.
- Database credentials.
- Encryption keys.
- SMTP credentials.
- Session cookies.

Security-sensitive administrative actions must be audited.

Audit records must not contain authentication secrets.

## 14. Testing Requirements

Security tests must cover:

- Invalid and unauthorized roles.
- Anonymous access to protected endpoints.
- Cross-role authorization failures.
- Staff access to kiosk-only endpoints.
- Kiosk access to staff-only endpoints.
- Malformed credentials.
- Invalid cryptographic keys.
- Tampered encrypted data.
- Authentication context isolation.
- Client-supplied identity spoofing.
- Session expiration and revocation.
- OTP replay and concurrent consumption.
- TOTP replay prevention.

Use synthetic data exclusively in automated tests.

Test-only authentication hooks must never be included in
production application code.

## 15. Current Implementation Status

### Implemented and locally verified

- Shared role definitions.
- Shared authentication request and response schemas.
- Security constants.
- Security environment validation utilities.
- Secure random token generation.
- SHA-256 token hashing.
- OTP generation and HMAC-SHA-256 hashing.
- AES-256-GCM encryption utilities.
- Authentication repository interfaces.
- Request authentication context.
- Anonymous authentication initialization.
- Role-based authorization middleware.
- Kiosk authorization middleware.
- Automated foundation and authorization tests.

### Pending Implementation

- PostgreSQL-backed authentication repositories.
- Email OTP delivery.
- Atomic OTP consumption.
- Persistent staff sessions.
- TOTP enrollment and verification.
- TOTP challenge persistence and replay protection.
- Actual kiosk token verification.
- Device provisioning and credential rotation.
- Authentication startup secret validation.
- Account eligibility and domain enforcement.
- CSRF protection for state-changing requests.
- Authentication-specific rate limiting.
- Production security integration tests.
- Security audit logging.
- Encryption key rotation and recovery procedures.

The current authentication foundation does not authenticate real
staff or kiosk credentials.

Protected routes remain inaccessible without a trusted
authenticated context.

This foundation must not be treated as a production-ready
authentication system.

## Email OTP authentication

See [Email OTP Authentication](security/email-otp.md)
for the implemented OTP security policy, service
lifecycle, HTTP route foundation, known limitations
and production activation requirements.

## 16. Shared Contract Security and Privacy Boundaries

This section records the security boundaries introduced by the shared
contract implementation through Step 183.

It supplements the existing authentication and authorization policies.
It does not replace established staff permissions or establish that
pending runtime security mechanisms have been implemented.

See the [Shared API Contract Reference](api/shared-contracts.md)
and the [Shared Package README](../packages/shared/README.md).

### SEC-01 — Runtime validation boundaries

The shared package defines runtime validation schemas, TypeScript
types and contextual consistency checks.

Schema validation does not authenticate callers, authorize operations,
establish database integrity or prove that transactions committed.

The API must independently enforce authentication, authorization,
business rules and persistence requirements.

TypeScript types alone must not be used to validate untrusted data.

### SEC-02 — Strict request and response validation

New strict domain contracts reject unexpected fields.

Consumers must validate untrusted input using the appropriate schema
and use the parsed output rather than the original input.

API responses must be explicitly constructed from permitted fields.

Internal database records and authentication contexts must not be
serialized directly into public responses.

Existing foundation contracts retain their documented validation
behavior until deliberately revised.

Contextual validation must be applied where request-response
relationships are required.

### SEC-03 — Staff and kiosk authentication separation

Staff and kiosk authentication remain independent mechanisms.

A valid staff identity does not grant kiosk permissions.

A valid kiosk identity does not grant staff permissions.

Authentication and authorization must be enforced by trusted
backend middleware.

Anonymous or invalid authentication must not grant protected access.

Existing HTTP 401 and HTTP 403 policies remain applicable.

### SEC-04 — Server-authoritative device identity

The authenticated device UUID is the authoritative kiosk identity.

Device identity must be established from validated credentials
and trusted backend authentication context.

Client-supplied identity headers, request body fields, device names
and browser storage values must not establish backend identity.

Kiosk scan requests must not contain device identifiers or credentials.

The proposed kiosk identity endpoint is GET /api/kiosk/me.

Its response must contain only the authenticated device identity
defined by KioskDeviceMeResponseSchema.

This endpoint remains a proposed runtime integration target.

### SEC-05 — Device credential representation

KioskDeviceTokenSchema validates the canonical unpadded Base64URL
representation of a 32-byte credential.

The encoded representation contains exactly 43 characters.

Credential validation must not trim or normalize the supplied token.

A syntactically valid credential does not establish authenticity,
entropy, active device status or authorization.

Production credentials must be generated using cryptographically
secure randomness.

Shared credential syntax has been verified against the existing
backend token validation utility.

### SEC-06 — Credential storage and transmission

The existing kiosk credential requirements remain authoritative.

Kiosk credentials are transmitted through the x-kiosk-token header
over HTTPS in production.

Database storage uses SHA-256 token hashes.

Raw credentials must not be persisted in database device records.

Raw credentials and credential hashes must not appear in public
device identity or management profile responses.

Credentials must not be embedded in frontend builds, source code,
offline scan records or application logs.

The existing prohibition on returning authentication tokens in JSON
responses remains in force.

A secure provisioning and credential delivery mechanism must be
resolved before runtime provisioning is implemented.

### SEC-07 — Credential rotation

Credential rotation changes the credential associated with an
existing device without changing its stable device UUID.

Rotation must not transfer queue ownership or create a new device
identity merely because the credential changed.

The previous credential must fail subsequent authentication after
successful rotation.

Credential replacement and relevant audit persistence must be
coordinated atomically.

The treatment of already authenticated in-flight requests requires
an explicit runtime policy.

Rotation authorization and secure credential delivery remain
pending runtime design and implementation.

### SEC-08 — Device replacement and revocation

Provisioning a different device must establish a distinct device UUID.

Replacement devices must not automatically inherit pending scans
belonging to another device.

Inactive and revoked devices must not authenticate.

Revocation must not silently delete or transfer locally queued scans.

Device names are descriptive labels and must not determine identity
or queue ownership.

Device lifecycle operations require explicit management authorization
and security auditing.

Automatic device reactivation and deletion are outside the current
shared contract scope.

### SEC-09 — Kiosk response privacy

Kiosk scan responses must expose only the fields permitted by the
canonical outcome-specific response schema.

WELCOME, GOODBYE and ALREADY_LOGGED may expose the permitted display
person representation.

The display person representation contains only firstName and
department.

INVALID_ID and INACTIVE_ID responses must not contain person details
or attendance actions.

Internal identifiers, complete person records, credentials and
credential hashes must not be included in public kiosk responses.

This privacy boundary is implemented and tested in the shared package.

Existing API and frontend consumers must be updated to enforce it
before runtime integration is considered complete.

### SEC-10 — Offline queue ownership

The stable authenticated device UUID must determine offline queue
ownership independently of the current credential.

Every newly queued scan must have an established device owner.

Queue retrieval, counting, claiming, completion, rejection,
interrupted-scan recovery and authentication-blocked recovery
must be scoped to the owning device.

Credential rotation for the same device preserves queue ownership.

Provisioning a different device must isolate its queue.

Device changes must prevent stale synchronization work from
submitting another device's scans.

Queue ownership must initially originate from server-confirmed
device identity.

Previously verified identity may support offline restart, but it
does not establish current backend authorization.

Locally queued attendance is not confirmed attendance.

Browser queue isolation does not protect against malicious scripts
with access to the same browser origin.

These requirements remain pending frontend integration and testing.

### SEC-11 — Legacy queue record quarantine

The proposed migration policy for existing queue records without
established ownership is quarantine.

Unowned records must not be automatically assigned to whichever
device authenticates next.

Quarantined records must not participate in normal synchronization.

Migration must preserve records without silently deleting or
transferring them.

Any recovery or reconciliation workflow requires an explicitly
authorized policy and appropriate auditability.

The exact migration, retention and recovery mechanisms remain
pending design and implementation.

### SEC-12 — Idempotency and replay protection

The authoritative kiosk scan idempotency identity is the pair
(device_id, scan_id).

The device identifier must originate from authenticated backend
context.

The scan identifier must originate from the validated scan request.

Retries must preserve the original scanId, barcode and scannedAt.

KioskScanExchangeSchema requires the response scan timestamp to
represent the original request scan instant.

The backend must enforce atomic attendance processing and
idempotency persistence.

Concurrent submissions must not produce duplicate attendance effects.

Reusing an idempotency identity with a conflicting request payload
must not silently create another attendance operation.

Authentication failures must not cause silent queue deletion.

HTTP 408, 425 and 429 must not be classified as permanent scan
rejections solely because they are client-error status codes.

Database transactions, replay behavior, retention and concurrency
require runtime integration verification.

### SEC-13 — Settings authorization

The existing staff role policy remains authoritative.

Librarians retain attendance mode management permissions.

Administrator-only settings management is not an established policy
for all settings fields.

LibrarySettingsSchema defines four operational settings fields.

UpdateSettingsRequestSchema represents a complete settings object,
not a partial update.

The precise field-level authorization model and route design must
be resolved before settings update integration.

A complete settings replacement must not permit a caller to modify
fields outside their authorized permissions.

Settings changes require backend authorization, transactional
persistence and appropriate auditing.

Concurrent updates and lost-update prevention require an explicit
runtime policy.

Authenticated kiosk access to operational settings must not grant
settings modification privileges.

### SEC-14 — Reporting and historical data privacy

Reporting and attendance access must remain subject to the existing
staff authorization policy.

Schema validation does not grant access to attendance records,
person profiles, analytics or exports.

Historical reporting must use the attendance attributes associated
with each visit rather than silently substituting current person
profile attributes.

Reporting calendar dates must use Asia/Kolkata.

The implemented reporting range limit is 366 inclusive calendar days.

This validation limit is not a database performance guarantee.

Reporting responses and exports must disclose only authorized data.

Cursor syntax validation does not establish cursor authenticity,
filter binding or authorization.

Actual database filtering, aggregation, export authorization and
data access boundaries require runtime verification.

### SEC-15 — Security logging and error sanitization

The existing logging prohibitions remain in force.

Credential hashes, raw authentication inputs, full validation inputs
and unnecessary personal information must not be included in
application diagnostics.

Client-facing errors must not expose internal SQL details,
authentication secrets or stack traces.

Security-sensitive device lifecycle operations and settings changes
must be audited.

Audit records must not contain authentication secrets.

Diagnostic logging and audit persistence must be designed to preserve
accountability without unnecessarily exposing personal information.

### SEC-16 — Runtime security verification

At the completion of Step 183, shared contract verification included:

- 128 public runtime exports.
- 110 public validation schemas.
- 14 contextual exchange schemas.
- 4501 shared package tests across 30 files.
- 5027 repository tests across 55 files.
- 8087 device credential format parity comparisons with the existing
  backend token validation utility.

These are historical verification results, not production security
certification.

The shared contract implementation does not establish completion
of the following runtime controls:

- PostgreSQL-backed device authentication.
- Device provisioning, credential rotation and revocation.
- Device-scoped offline queue migration and synchronization.
- Authentication and authorization enforcement on integrated routes.
- Atomic attendance processing and concurrent idempotent replay.
- Settings field-level authorization and concurrent update handling.
- Authorized reporting and export operations.
- Production security logging and audit persistence.
- Browser compatibility and physical scanner verification.

Runtime integration must include positive, negative, privacy,
authorization, replay, concurrency and failure-recovery tests.

Only synthetic data may be used in automated verification.

The existing implementation status sections remain historical
foundation records. This section adds the shared-contract checkpoint
without asserting that unrelated authentication work is complete.

Passing shared contract tests does not establish production readiness.

## PR #19 independent review security clarifications

These supplementary requirements record the security and integrity
boundaries associated with the independent shared contract review.

Existing authentication, authorization, device ownership, privacy,
idempotency, logging, and runtime verification requirements remain
applicable.

The following clarifications do not introduce new authentication
mechanisms, modify database permissions, or establish production
security acceptance.

### REV19-SEC01: Canonical timestamp validation

Untrusted UTC timestamp values must be validated using the canonical
shared timestamp contract.

Consumers requiring chronological comparison must use the existing
precision-aware `compareUtcTimestamps` implementation exposed through
the canonical shared package root.

Do not introduce duplicate timestamp comparison implementations or
depend on unsupported package deep imports.

The comparator validates both operands and returns null when either
operand is invalid.

A successful timestamp validation establishes compliance with the
timestamp representation contract only.

It does not establish:

- Timestamp authenticity.
- Device clock accuracy.
- Actual physical scan time.
- Device authentication.
- Authorization to submit a scan.
- Database storage compatibility.

The backend remains responsible for enforcing applicable authentication,
authorization, and business rules independently of timestamp validation.

### REV19-SEC02: Invalid persisted record handling

Persisted queue records must be treated as potentially untrusted data.

Validate persisted timestamps before chronological ordering, including
when the queue contains only one record.

Invalid comparison results must not be interpreted as equality or
silently converted into a valid ordering result.

Invalid persisted records must not be transmitted as valid scans.

Apply the established queue recovery or quarantine policy while
preserving the record's ownership and original payload where available.

Do not silently delete, repair, reassign, or replay invalid records.

Recovery and diagnostic behavior must preserve existing privacy and
logging restrictions.

Production acceptance requires verification that invalid records cannot
bypass validation or device ownership boundaries.

### REV19-SEC03: Chronological ordering integrity

Accepted UTC timestamps may contain variable fractional precision.

Raw timestamp string ordering and millisecond-only conversions must not
be used where they would lose accepted chronological distinctions.

Equivalent fractional timestamp representations compare equally.

When deterministic processing order is required, equivalent instants
must be resolved through an explicitly defined secondary ordering
policy.

The synthetic shared consumer regression suite demonstrates one
deterministic secondary ordering mechanism.

It does not establish the production queue's insertion-order semantics.

Chronological ordering must not be used as a substitute for:

- Device authentication.
- Queue ownership validation.
- Backend authorization.
- Duplicate scan detection.
- Idempotency enforcement.
- Attendance state transition validation.

The production tie-breaking and recovery policies require separate
integration verification.

### REV19-SEC04: Retry payload and idempotency preservation

The original `scanId`, `barcode`, and `scannedAt` values must be
preserved throughout queue persistence, ordering, synchronization,
recovery, and retry operations.

Timestamp comparison must not rewrite or normalize the original
stored timestamp representation.

Retries must not generate replacement scan identifiers.

Equivalent chronological instants do not independently establish
equivalent request payloads or identical idempotency operations.

The existing device-scoped idempotency requirements remain applicable.

The authenticated device identity and scan identifier establish the
existing idempotency scope. Timestamp comparison does not replace
request payload consistency checks.

The backend must enforce the agreed request consistency and conflict
handling policies.

Database timestamp conversion must not silently alter the original
retry payload or weaken idempotency guarantees.

### REV19-SEC05: Device ownership and authentication separation

Timestamp ordering must operate within the applicable device ownership
boundary.

Ordering, retry, recovery, and synchronization operations must not
transfer queued scans between device identities.

The backend must derive the authenticated device identity from trusted
authentication context rather than client-supplied scan payload fields.

Credential rotation for the same stable device identity must preserve
the applicable queue ownership relationship.

Provisioning a different device identity must not grant access to
another device's pending scans.

Revocation and replacement must preserve the established quarantine,
ownership, and authorization requirements.

Locally persisted device ownership information does not independently
establish current server-side authentication.

The public comparator does not grant access to queued records or
establish device authorization.

Production acceptance requires separate verification of credential
rotation, device replacement, revocation, queue isolation, and retry
authorization.

### REV19-SEC06: Resource and precision boundaries

The existing UTC timestamp contract and comparator remain unchanged
apart from the comparator's public package exposure.

Consumers must enforce appropriate input-size, collection-size, and
resource boundaries at their respective trust boundaries.

Support for variable fractional timestamp precision does not establish
unlimited processing capacity.

The comparator's ability to preserve accepted fractional precision
does not establish equivalent precision in:

- JavaScript Date conversions.
- Database driver conversions.
- PostgreSQL timestamp storage.
- Database timestamp retrieval.
- Runtime serialization and deserialization.

The database runtime precision policy must be characterized and
documented before production acceptance.

Any unavoidable precision limitation must be evaluated against
chronological ordering, attendance processing, request consistency,
and idempotency requirements.

Do not silently introduce a new shared timestamp precision restriction
or database migration as part of this public export correction.

Existing request limits, authentication controls, and resource
protection requirements remain in force.

### REV19-SEC07: Analytics integrity

The existing analytics summary response structure remains unchanged.

Backend aggregation must calculate average duration exclusively from
eligible completed entry-exit visits.

Entry-only, open, and automatically closed visits must be excluded.

When no eligible completed visits exist, the average duration must be
null, regardless of the total visit count.

A valid numeric zero must remain distinguishable from an unavailable
average duration.

Hourly analytics buckets must represent Asia/Kolkata reporting hours.

The existing people search minimum of two characters after trimming
remains applicable.

These requirements do not replace reporting authorization, historical
visit snapshot semantics, privacy controls, pagination validation, or
permitted response field projection.

Shared response validation alone cannot establish the correctness of
the underlying database population or aggregation.

Backend integration tests must verify the eligible visit population,
reporting filters, nullable duration semantics, and reporting timezone
boundaries.

### REV19-SEC08: Security verification and acceptance boundaries

The public comparator export and synthetic shared regression tests
establish shared package behavior only.

They do not independently establish:

- Production IndexedDB queue security.
- Device credential lifecycle correctness.
- Production queue ownership isolation.
- Backend scan authentication and authorization.
- Database timestamp round-trip precision.
- Backend idempotency correctness.
- Analytics aggregation correctness.
- Production deployment readiness.

Component-specific security and integration evidence remains required.

Verification evidence must identify the tested commit, relevant
configuration, test scope, results, and remaining limitations.

Use synthetic test data and approved test environments.

Do not expose device credentials, session tokens, authentication
secrets, personal identifiers, or complete sensitive request payloads
in verification logs.

Existing independent review and protected-main quality gates remain
mandatory.

These supplementary records do not constitute formal PR approval,
runtime security acceptance, or deployment authorization.
