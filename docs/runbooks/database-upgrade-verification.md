# PostgreSQL Existing-Volume Upgrade Verification

## Scope

This document records development database compatibility testing
performed for the PostgreSQL database foundation in PR #15.

The tested PostgreSQL version is 16.16.

Testing used isolated Docker Compose projects and synthetic data.
The results do not establish compatibility with arbitrary PostgreSQL
installations or production databases.

## Verified legacy upgrade

The original database configuration used library_migrate as the
PostgreSQL initialization superuser with OID 10.

The upgraded configuration separates the following identities:

- library_bootstrap: PostgreSQL bootstrap administrator.
- library_migrate: restricted application schema owner.
- library_app: restricted runtime application identity.

The upgrade preserved the original bootstrap identity by renaming
the role rather than attempting to remove its superuser privileges.

A temporary administrative role was used during the controlled
role transition and removed after verification.

## Backup and recovery evidence

- Pre-upgrade logical database backup created.
- PostgreSQL global objects exported.
- PostgreSQL configuration files preserved.
- Backup checksums verified.
- Pre-upgrade database independently restored.
- Restored synthetic data fingerprint matched the source.
- Restored sequence and constraint state verified.
- Post-upgrade backup created and checksums verified.

The post-upgrade backup has not undergone an independent restore.

Logical backup verification does not establish production disaster
recovery readiness.

## Data preservation

The legacy database contained 1,000 synthetic records.

The following properties were preserved:

- All 1,000 records.
- Exact deterministic data fingerprint.
- Identity sequence state.
- Primary key constraint.
- Unique reference constraint.

Data preservation was verified after role separation, container
recreation, application migrations and functional testing.

## Authentication and privileges

Verified results:

- All seven configured HBA rules use SCRAM-SHA-256.
- All three database identities authenticate over TCP.
- All three identities authenticate over Unix sockets.
- Passwordless socket authentication is rejected.
- Runtime and migration roles are not superusers.
- Restricted roles cannot create databases or temporary tables.
- Runtime role cannot create application schema objects.
- Runtime role cannot access migration metadata.
- Runtime role cannot access the legacy fixture table.
- Temporary upgrade administrator removed.

## Existing-volume container recreation

The existing PostgreSQL container was recreated using the current
Docker Compose configuration.

Verified results:

- Original database volume identity preserved.
- PostgreSQL initialization correctly skipped.
- Current database healthcheck passed.
- Provisioning and healthcheck scripts mounted read-only.
- Database network remained internal.
- No PostgreSQL ports were published.
- Original development database container remained unchanged.

## Application migration compatibility

All four application migrations were applied successfully:

1. Core application schema.
2. Kiosk scan idempotency.
3. TOTP security.
4. Authentication rate limiting.

A repeated migration execution applied zero additional migrations.

The upgraded database contained twelve application tables,
one legacy fixture table and one migration metadata table.

All application constraints and indexes were valid.

## Functional regression testing

The existing database functional suites were executed against the
upgraded legacy database.

| Suite                        | Assertions |
| ---------------------------- | ---------: |
| Core schema                  |         67 |
| Kiosk idempotency            |         20 |
| TOTP security                |         29 |
| Authentication rate limiting |         27 |
| Total                        |        143 |

All 143 assertions passed.

No transactional application test records remained after rollback.
The four default settings and 1,000 legacy records were preserved.

## Database state classification

The read-only state inspector distinguishes:

- LEGACY
- PARTIALLY_PROVISIONED
- CURRENT_ROLE_LAYOUT
- INTERRUPTED_UPGRADE
- MANUAL_REVIEW_REQUIRED
- UNSUPPORTED_DATABASE
- UNSUPPORTED_VERSION

Classification identifies role layout, not complete database health.

The legacy, partially provisioned and current role layouts were
verified against isolated or existing development databases.

Partially provisioned databases were rejected by the automatic
legacy upgrade preflight without deleting existing roles.

## Operational limitations

The existing upgrade scripts are controlled test utilities.

They are not general-purpose production database migration tools.

Automatic recovery of partially provisioned or interrupted
installations is not supported.

Unknown roles, ownership arrangements, extensions and custom
database objects require independent inspection.

Do not delete existing volumes, remove existing roles or overwrite
credentials to bypass a failed preflight.

Database functional and concurrency verification in GitHub Actions
is a separate acceptance requirement.

## Additional negative classification tests

The following states were independently simulated in the
isolated partial-test environment:

- INTERRUPTED_UPGRADE: temporary upgrade administrator detected.
- MANUAL_REVIEW_REQUIRED: unexpected custom role detected.

Both classifications returned the expected result.

Temporary test roles were removed after verification.

The partially provisioned database returned to its original
PARTIALLY_PROVISIONED classification.

Both isolated upgrade test volumes were preserved.
