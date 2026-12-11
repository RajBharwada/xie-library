# Email OTP Authentication

## Implementation status

The email OTP service layer and initial HTTP route
foundation are implemented and tested.

Production authentication is not enabled.

The default application does not register the
authentication routes until the required persistent
repositories and authentication completion mechanisms
are available.

## Staff eligibility

Authentication is restricted to explicitly authorized
staff accounts.

Both the staff account and associated person record
must be active.

Allowed domains:

- Faculty: xavier.ac.in
- Librarian: xavier.ac.in
- Admin: xavier.ac.in or student.xavier.ac.in

A permitted email domain alone does not grant access.

The account must exist in the staff allowlist and
satisfy the configured role and domain policy.

## OTP security policy

| Parameter                    | Value            |
| ---------------------------- | ---------------- |
| OTP length                   | 6 decimal digits |
| Validity                     | 10 minutes       |
| Maximum incorrect attempts   | 5                |
| Resend cooldown              | 60 seconds       |
| Request limit per email      | 5 per hour       |
| Request limit per IP         | 20 per hour      |
| Verification limit per email | 10 per hour      |
| Verification limit per IP    | 50 per hour      |
| HTTP request-code limit      | 30 per minute    |
| HTTP request body limit      | 4096 bytes       |

OTP generation uses a cryptographically secure random
number generator.

Leading zeroes are preserved.

OTP records store HMAC-SHA-256 digests rather than
plaintext verification codes.

The OTP HMAC secret must be protected and must not
be committed to source control.

Hash comparisons use timing-safe comparison where
applicable.

## OTP issuance lifecycle

1. Validate and normalize the email address.
2. Enforce IP and email request limits.
3. Verify staff eligibility.
4. Generate an issuance identifier and OTP.
5. Calculate the OTP HMAC.
6. Atomically enforce the resend cooldown.
7. Create or replace the current OTP record.
8. Deliver the verification email.
9. Return the generic request response.

A successful replacement resets the per-issuance
attempt counter.

It does not reset the aggregate verification
rate limit.

Requests blocked by the email-specific rate limit
still consume an available IP request allowance.

## OTP verification lifecycle

1. Validate the email address and submitted code.
2. Enforce verification rate limits.
3. Verify current staff eligibility.
4. Calculate the candidate OTP HMAC.
5. Atomically verify and consume the OTP.
6. Recheck staff eligibility and identity.
7. Determine the required authentication stage.

Faculty proceed to session creation.

Administrators and librarians must complete TOTP
before an authenticated session can be established.

Successful email OTP verification alone does not
establish an authenticated session.

## Repository requirements

The production OTP repository must enforce:

- Atomic issuance and replacement.
- Atomic resend cooldown checks.
- Staff identity matching.
- Expiration checks.
- Maximum attempt limits.
- Single-use consumption.
- Conditional invalidation.
- Concurrent request safety.
- Expired record cleanup.

The production rate-limit repository must provide
persistent, atomic enforcement across application
instances.

In-memory repositories are test infrastructure only.

They must never be used as production persistence.

## SMTP security

SMTP configuration supports:

- Port 465 with implicit TLS.
- Port 587 with mandatory STARTTLS.
- TLS certificate verification.
- Minimum TLS version 1.2.
- Bounded connection and socket timeouts.
- Sanitized delivery errors.

SMTP debug logging is disabled.

Email credentials and verification codes must not
appear in application logs.

Failed delivery triggers conditional invalidation
of the corresponding unused issuance.

A delayed failure must not invalidate a newer
replacement issuance.

Actual SMTP connectivity and delivery remain
unverified.

## HTTP route foundation

Prepared endpoint:

POST /api/auth/request-code

The route implements:

- Strict shared Zod request validation.
- Exact trusted-origin comparison.
- Server-derived request IP.
- Request body size restriction.
- Additional HTTP rate limiting.
- Strict response validation.
- Standardized sanitized errors.
- No-store response caching policy.

The route is tested using isolated Fastify
applications.

It is not registered in the default application.

The remaining authentication endpoints must not
be enabled until their required security mechanisms
are implemented.

## Origin and CSRF protection

Authentication requests require an exact matching
configured browser origin.

The configured origin must be a canonical HTTP
or HTTPS origin without credentials, paths,
queries or fragments.

Missing and untrusted Origin headers are rejected.

Origin validation is not an authentication mechanism.

Non-browser clients can construct arbitrary Origin
headers.

Session-based state-changing endpoints require
appropriate CSRF protection before production use.

Production deployment must require HTTPS.

## Known limitations

### Account enumeration

Generic responses reduce direct account enumeration.

However, synchronous SMTP delivery can introduce
observable timing differences between eligible and
ineligible accounts.

This must be mitigated before production activation.

### Repeated OTP values

Random six-digit OTPs can occasionally repeat.

The current HMAC binds the email address and OTP
value, not the issuance identifier.

A replacement issuance invalidates the previous
record but does not guarantee a different numeric
OTP value.

### Trusted reverse proxy

Fastify currently does not trust forwarded client
IP headers.

A narrowly scoped trusted-proxy configuration must
be implemented and tested before deployment behind
Caddy.

Unrestricted trust of forwarded headers is prohibited.

### Database concurrency

The current test repositories exercise expected
atomic behaviour within a single JavaScript process.

They do not establish PostgreSQL transaction safety
or distributed concurrency guarantees.

Real PostgreSQL integration and concurrency tests
are required.

### Delivery invalidation failure

If SMTP delivery fails and repository invalidation
also fails, the OTP may remain valid until expiry.

The production implementation must address this
failure mode and provide sanitized operational
monitoring.

### Eligibility race conditions

Eligibility is checked during issuance and
verification.

Session and TOTP challenge creation must also
revalidate current account eligibility and role.

### Rate-limit key rotation

Rotating the HMAC key used for rate-limit identifier
derivation can make existing counters inaccessible.

Production key rotation procedures must account
for this behaviour.

### Startup validation

Authentication-specific environment configuration
and origin policy must be validated during startup
before production authentication is enabled.

## Production activation requirements

- [ ] PostgreSQL OTP repository.
- [ ] PostgreSQL staff repository.
- [ ] Persistent rate-limit repository.
- [ ] Real database concurrency tests.
- [ ] SMTP connectivity and delivery verification.
- [ ] Timing-based enumeration mitigation.
- [ ] Trusted reverse-proxy configuration.
- [ ] Production HTTPS enforcement.
- [ ] Authentication startup validation.
- [ ] Secure persistent session creation.
- [ ] TOTP challenge creation and verification.
- [ ] Authentication audit logging.
- [ ] Session and CSRF protection.
- [ ] Expired authentication record cleanup.
- [ ] Operational monitoring.
- [ ] Production authentication route registration.

## Verification checkpoint

At the Phase 9 HTTP foundation checkpoint:

- 502 automated tests passed.
- 24 test suites passed.
- Shared and API builds passed.
- API TypeScript verification passed.
- New HTTP test files passed strict TypeScript checks.
- ESLint passed.
- Prettier passed.
- npm audit reported zero known vulnerabilities.

These results do not constitute a production security
certification or proof that the system is free of
vulnerabilities.
