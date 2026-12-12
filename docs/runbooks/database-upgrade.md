# PostgreSQL Existing-Volume Upgrade and Recovery

## 1. Purpose

The database foundation introduces separate PostgreSQL identities:

- library_bootstrap: bootstrap administrator.
- library_migrate: restricted migration and schema ownership role.
- library_app: restricted application runtime role.

Earlier development installations may have used library_migrate
as the PostgreSQL initialization superuser.

PostgreSQL initialization scripts execute only when the data
directory is initialized for the first time.

Updating Docker Compose environment variables does not rename
existing database roles, change existing passwords or rerun
initialization scripts.

## 2. Mandatory precautions

Before upgrading an existing installation:

- Stop application writes.
- Identify the exact Docker project and PostgreSQL volume.
- Record the existing PostgreSQL version and container configuration.
- Preserve the existing environment file securely.
- Create a logical database backup.
- Export PostgreSQL global objects.
- Preserve PostgreSQL configuration files.
- Verify backup checksums.
- Independently restore the backup before modifying the source.
- Arrange a maintenance window.

Never execute the following against an existing database to
resolve an initialization or authentication problem:

- docker compose down --volumes
- docker volume prune
- docker system prune --volumes

Do not remove existing database roles or reset passwords merely
to bypass a failed security preflight.

Database backups and global object exports may contain sensitive
information and must never be committed to Git.

## 3. Inspect the existing database

Identify the PostgreSQL container:

    docker ps -a --format 'table {{.Names}}\t{{.Status}}'

Inspect its mounted database volume:

    docker inspect xie-library-postgres-1 \
      --format '{{range .Mounts}}{{println .Name .Destination}}{{end}}'

Inspect the PostgreSQL image:

    docker inspect xie-library-postgres-1 \
      --format '{{.Config.Image}}'

The database state inspection SQL is located at:

    db/upgrade/inspect-state.sql

Execute this SQL through an authenticated PostgreSQL administrative
connection to the existing database.

For a running standard development container whose configured
POSTGRES_USER and POSTGRES_PASSWORD still match its actual
administrative credentials:

    docker exec -i xie-library-postgres-1 sh -eu -c '
      PGPASSWORD="$POSTGRES_PASSWORD" \
      psql -X -w -v ON_ERROR_STOP=1 \
        -h 127.0.0.1 \
        -U "$POSTGRES_USER" \
        -d "$POSTGRES_DB"
    ' < db/upgrade/inspect-state.sql

If authentication fails, stop and recover the correct existing
credentials. Do not change the volume or bypass authentication.

The inspection SQL is read-only.

## 4. Database state classification

### LEGACY

The original bootstrap identity is library_migrate with OID 10.

A controlled upgrade may be possible after the complete legacy
identity and application object preflights pass.

Classification alone does not authorize an upgrade.

### CURRENT_ROLE_LAYOUT

The database has the expected bootstrap, migration and application
role layout.

Run the current healthcheck and migration security preflight before
applying application migrations.

Do not execute the legacy role transition again.

### PARTIALLY_PROVISIONED

Some target roles already exist, but the expected role layout is
incomplete.

Automatic upgrade is not supported.

Preserve all existing roles, credentials, ownership and grants.
Arrange supervised recovery.

### INTERRUPTED_UPGRADE

A temporary upgrade administrator exists.

Do not blindly restart the upgrade.

Inspect the committed role layout, authentication configuration,
ownership and backup state before selecting a recovery action.

### MANUAL_REVIEW_REQUIRED

Unexpected roles or unsupported role arrangements were detected.

Do not proceed with the legacy upgrade.

### UNSUPPORTED_DATABASE or UNSUPPORTED_VERSION

The database does not meet the supported database name or
PostgreSQL version requirements.

Arrange a separate migration procedure.

## 5. Fresh development installations

Developers without an existing PostgreSQL data volume should use
the current development setup instructions.

The current initialization script provisions the required roles
when PostgreSQL initializes a new data directory.

Verify the PostgreSQL healthcheck and migration preflight before
applying migrations.

Do not treat an existing but unhealthy volume as a fresh
installation.

## 6. Already upgraded installations

For a standard development installation with verified current
credentials and the expected role layout:

    docker compose config --quiet

    docker compose up -d --no-deps \
      --wait --wait-timeout 120 postgres

    npm run db:migrate:build

    npm run db:migrate:check

Only after confirming that the target database is correct,
the backup is verified and the migration is authorized:

    npm run db:migrate

A repeated migration execution should apply no additional
migrations when the database is already current.

Do not run these commands against a legacy or partially
provisioned database without resolving its state first.

## 7. Controlled legacy upgrade procedure

The verified legacy upgrade used the following sequence:

1. Verify the original PostgreSQL identity and volume.
2. Stop application writes and isolate the database.
3. Create and independently verify the pre-upgrade backup.
4. Execute the legacy identity preflight.
5. Execute the legacy application object preflight.
6. Establish an isolated maintenance environment.
7. Create a temporary administrative identity.
8. Rename the original OID 10 bootstrap role to library_bootstrap.
9. Create restricted migration and application identities.
10. Transfer supported application object ownership.
11. Restrict database and schema privileges.
12. Harden PostgreSQL authentication to SCRAM-SHA-256.
13. Verify authentication for all three database identities.
14. Verify that passwordless authentication is rejected.
15. Remove the temporary upgrade administrator.
16. Verify legacy data, constraints, indexes and sequences.
17. Create a post-upgrade backup.
18. Recreate the container using the current Compose configuration.
19. Verify the existing volume and current healthcheck.
20. Run the migration security preflight.
21. Apply application migrations.
22. Repeat migration execution to verify idempotency.
23. Execute database regression tests in an isolated environment.

The upgrade SQL is located in db/upgrade/.

The isolated test utilities are located in db/tests/upgrade/.

These utilities are restricted to the synthetic legacy-test
environment. They must not be redirected to a teammate's database
without a separately reviewed operational procedure.

The tested procedure is not a general-purpose automatic upgrader.

Developers requiring an existing-volume upgrade should arrange
a supervised maintenance session with the database maintainer.

## 8. Recovery after failure

If a preflight fails before modification:

- Stop the upgrade.
- Preserve the original database.
- Record the failure without exposing credentials.
- Investigate the unsupported state.

If a role transition or authentication change fails:

- Keep the database isolated.
- Preserve the temporary administrator credential if one exists.
- Inspect the actual committed role and ownership state.
- Do not assume every previous step was rolled back.
- Do not blindly rerun role creation or role renaming.
- Do not enable passwordless network authentication.

If recovery cannot be safely completed:

- Preserve the failed database volume.
- Restore the verified backup into a separate recovery volume.
- Reconstruct the required role and ownership configuration.
- Verify data fingerprints, constraints and sequences.
- Validate authentication and permissions.
- Switch application access only after independent verification.

Do not overwrite the original database volume during recovery.

## 9. Acceptance criteria

An upgraded database is acceptable only when:

- The expected database volume has been preserved.
- The bootstrap identity retains OID 10.
- Migration and application roles are restricted.
- Application schema ownership is correct.
- Runtime access to migration metadata is denied.
- Authentication uses SCRAM-SHA-256.
- Temporary upgrade administrators are removed.
- Existing data and sequence state are preserved.
- The current PostgreSQL healthcheck passes.
- Migration security preflight passes.
- Application migrations complete successfully.

Regression tests must run against an isolated test database,
not against live attendance records.

## 10. Verified evidence and limitations

See database-upgrade-verification.md for the recorded upgrade
verification results.

The controlled upgrade was tested with PostgreSQL 16.16 and
1,000 synthetic legacy records.

Arbitrary custom database objects, unknown roles, partially
provisioned databases and interrupted installations are not
automatically supported.

A complete production disaster recovery process requires
additional operational testing and institutional approval.
