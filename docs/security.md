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
