# Staff Authentication Lifecycle

## Purpose

Existing authentication credentials must not acquire additional
privileges following a staff account role change.

An OTP-only faculty session must never become an administrator
or librarian session without completing the required TOTP flow.

## Database enforcement

Migration 005 introduces transactional credential revocation
for security-sensitive staff and linked person changes.

Revocation covers:

- Existing staff sessions.
- Pending email OTP credentials.
- Pending TOTP authentication challenges.

The account mutation and credential revocation participate in
the same PostgreSQL transaction.

## Security-sensitive changes

Staff role, email, active status and encrypted TOTP secret
changes revoke existing authentication credentials.

Linked person active status changes also revoke authentication
credentials associated with that person.

Activation does not restore previously revoked credentials.

Replacing or removing the encrypted TOTP secret resets the
stored TOTP replay counter within the same account update.
Assigning the unchanged secret does not reset the counter.

Normal profile changes, unchanged security attributes and TOTP
replay-counter advancement do not revoke credentials.

## Credential preservation boundaries

OTP records are invalidated rather than deleted.

Existing OTP cooldown and persistent rate-limit records remain
effective after account security changes.

Pending TOTP challenges are consumed rather than deleted.

Revoked sessions require a new authentication flow.

## Database permissions

Lifecycle functions execute with invoker permissions.

No SECURITY DEFINER function or additional table privilege
is introduced by this migration.

All database object references are schema-qualified.

## Concurrency

Authentication completion and security-sensitive account
mutations must preserve compatible account locking semantics.

Already authorized in-flight operations are not automatically
cancelled by session revocation.

Future sensitive administrative operations must revalidate
authorization within their transactional mutation boundary.

## Acceptance status

Implementation pending PostgreSQL integration verification.

Required verification includes:

- Role elevation and reduction.
- Staff and linked person deactivation and reactivation.
- Email changes.
- TOTP secret replacement.
- Preservation after non-security profile changes.
- Preservation after TOTP replay-counter updates.
- Unchanged-value updates.
- Transaction rollback.
- Concurrent authentication and account mutation.
- Restricted application-role execution.
- Isolation between unrelated staff accounts.

This document does not authorize production deployment,
production credential generation or TOTP enrollment.

## Runtime activation

Staff authentication is explicitly enabled through
`STAFF_AUTH_ENABLED=true`.

The default is disabled to preserve compatibility with existing
kiosk and attendance runtime deployments.

When enabled, startup requires valid independent cryptographic
secrets, authentication domain policy and SMTP configuration.

Production staff authentication requires an HTTPS application origin.

SMTP transport construction does not send an email or verify
external SMTP availability during application startup.

SMTP delivery availability and credential correctness must be
verified separately before operational deployment.

Migration 005 must be applied and verified before enabling staff
authentication against an operational database.

The activation switch is not a substitute for database migration
verification or deployment acceptance.

## Authentication transaction guarantees

Successful authentication completion performs credential mutations
within a single PostgreSQL transaction.

For OTP-only authentication, OTP consumption, new session creation,
and revocation of previous browser credentials commit together.

For privileged authentication, OTP consumption, challenge creation,
and revocation of previous browser credentials commit together.
Successful TOTP completion also updates replay protection, consumes
the challenge, creates the session, and revokes previous browser
credentials within one transaction.

Failed OTP and TOTP attempts retain their intended failure accounting.
Rate-limit accounting remains independent of authentication completion.

The live schema-test acceptance exercises the real authentication
completion service and injects a synthetic failure before transaction
commit. It verifies restoration of the previous session and unused OTP,
and removal of the uncommitted replacement session.

The same OTP subsequently completes authentication successfully
through the HTTP runtime, replacing the previously valid browser
session.

The fault injection exists exclusively in the integration test.
Production authentication code contains no fault-injection switch.

## Deployment boundary

Staff authentication remains disabled unless explicitly enabled.

The Docker API service forwards authentication configuration through
environment variables. Real credentials must be supplied through the
approved deployment configuration.

Integration tests use synthetic staff identities, test-only
cryptographic keys, and an in-memory mail transport.

Successful local acceptance does not establish production SMTP
connectivity, real staff enrollment, or production deployment readiness.
