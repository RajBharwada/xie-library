# Database Infrastructure Runbook

## 1. Purpose

This document describes the PostgreSQL infrastructure,
database identities, migration tooling, security controls,
development environments, and recovery procedures used by
the XIE Library Attendance System.

## 2. Technology

- PostgreSQL 16
- Docker Compose
- node-pg-migrate
- Plain SQL migrations
- SCRAM-SHA-256 authentication
- PostgreSQL advisory locks
- Named persistent Docker volumes

## 3. Database identities

### library_bootstrap

Administrative PostgreSQL identity.

Responsibilities:

- Initial database provisioning
- Database role administration
- Backup and recovery
- Infrastructure maintenance

This identity must never be used by the application API.

### library_migrate

Restricted migration identity.

Responsibilities:

- Creating application database objects
- Executing version-controlled migrations
- Maintaining migration history
- Managing application object privileges

This identity is not a superuser and cannot create
databases or roles.

### library_app

Restricted application runtime identity.

Responsibilities:

- Performing explicitly authorized application queries
- Reading and modifying permitted application records

This identity cannot create schemas, tables, databases,
or roles.

Application privileges must be explicitly granted
through migrations.

## 4. Database schemas

### public

Contains application tables, indexes, constraints,
and other application database objects.

Owned by library_migrate.

library_app receives schema USAGE but not CREATE.

### library_meta

Contains migration metadata.

Owned by library_migrate.

library_app has no access to this schema.

## 5. Initial provisioning

The provisioning script is located at:

    db/bootstrap/001-provision-roles.sh

It runs automatically when PostgreSQL initializes
a new, empty database volume.

It creates restricted database identities, configures
schema ownership, and removes unnecessary privileges.

Initialization scripts do not run again when an existing
PostgreSQL data volume is reused.

Never delete an existing volume to rerun provisioning.

## 6. Environment configuration

Required database configuration includes:

- POSTGRES_DB
- POSTGRES_USER
- POSTGRES_PASSWORD
- LIBRARY_MIGRATE_PASSWORD
- LIBRARY_APP_PASSWORD
- DATABASE_URL
- MIGRATE_DATABASE_URL

The bootstrap, migration, and application passwords
must be distinct.

Real credentials belong in the ignored local .env file.

The tracked .env.example file must contain placeholders,
not real credentials.

Never commit database passwords, connection strings,
database archives, or PostgreSQL password verifiers.

## 7. Starting the development infrastructure

From the repository root:

    docker compose config --quiet
    docker compose up -d --build --wait
    docker compose ps

The expected running services are:

- postgres
- api
- caddy

The migrations service belongs to the tools profile
and is executed only when required.

## 8. Database healthcheck

Healthcheck implementation:

    db/healthcheck/postgres-healthcheck.sh

The healthcheck verifies authenticated connections
using the migration and application identities.

It also verifies essential database role restrictions,
schema ownership, and schema access permissions.

Manual execution:

    docker compose exec -T postgres \
      bash /usr/local/bin/postgres-healthcheck.sh

A successful healthcheck does not establish that all
application tables exist or that application queries work.

## 9. Migration tooling

Migration scripts are located in:

    db/migrations/

Migration administration scripts are located in:

    db/scripts/

Build the migration image:

    npm run db:migrate:build

Check migration readiness:

    npm run db:migrate:check

Apply pending migrations:

    npm run db:migrate

The migration runner validates database identity,
connection configuration, role restrictions, and
schema privileges before executing migrations.

Migration execution uses transactions and advisory
locking to prevent unsafe concurrent execution.

Migration history is stored in:

    library_meta.pgmigrations

Applied migrations must not be edited.

Corrections must be introduced through subsequent
version-controlled migrations.

## 10. Rollback policy

Automatic rollback is disabled by default.

Rollback requires:

- Development environment
- Explicit rollback enablement
- Explicit command confirmation
- A designated disposable database marker

Rollback must not be used against the original
development database or production databases.

The rollback marker is an accidental-operation
safeguard, not an independent security boundary.

## 11. Network isolation

PostgreSQL is connected to an internal Docker network.

The API can access the database network.

Caddy must not have direct access to the database
network.

PostgreSQL must not publish a host port.

The local gateway is available at:

    http://127.0.0.1:8080

Health endpoints:

    /gateway-health
    /api/health

Production deployment requires separate HTTPS and
server-hardening configuration.

## 12. Disposable database environment

Development database tests must use a separate
Compose project and persistent volume.

The disposable environment must use independent
credentials and an ignored environment file.

Development helpers:

    source db/scripts/dev-helpers.sh

Available helpers include:

- dc_test
- db_test_bootstrap
- db_test_migrate
- db_test_app
- expect_denied

The expect_denied helper checks for a nonzero command
exit status. The actual error must also be inspected
when establishing the reason for a denied operation.

The disposable environment must never share the
original database volume.

## 13. Original database administration

Local development administration helper:

    node db/scripts/original-db.js

Example:

    node db/scripts/original-db.js \
      library_bootstrap tcp \
      -c "SELECT current_database(), current_user;"

The helper supports TCP and Unix socket connections.

It is intended for authorized local administration,
not application execution.

It is not a security boundary.

## 14. Backup and recovery

Database archives must be stored outside tracked
repository content.

Local backup directory:

    backups/database/

Backup directories and files must have restrictive
filesystem permissions.

Logical backup verification includes:

- Successful pg_dump execution
- Archive table-of-contents inspection
- SHA-256 checksum verification
- Restoration into an isolated database
- Schema ownership comparison
- Schema permission comparison
- Default privilege comparison
- Database-level privilege comparison
- Schema definition comparison

Database roles and cluster-level configuration require
separate backup and recovery procedures.

Do not blindly restore cluster globals into an
existing PostgreSQL cluster.

Backup files may contain sensitive information and
must not be committed or publicly shared.

## 15. Restoration verification

An isolated logical database restoration has been
successfully tested.

The standard public schema comment required manual
reconciliation during the restoration procedure.

After reconciliation, original and restored schema
definitions matched.

The restoration identities intentionally used NOLOGIN
and did not reuse original database passwords.

This test verified the infrastructure schema and
privileges, not actual attendance record recovery.

## 16. Persistent storage

The original development volume is:

    xie-library_postgres_data

Container recreation must preserve this volume.

Before significant infrastructure changes:

1. Create and verify a database backup.
2. Record the existing volume identity.
3. Record database role identities.
4. Record relevant authentication configuration.
5. Recreate only the required container.
6. Verify volume and database preservation.
7. Verify authentication and service health.

Never execute docker compose down -v or remove
database volumes as a routine troubleshooting step.

## 17. Verification baseline

Infrastructure verification completed:

- Fresh database provisioning
- Restricted role authentication
- Schema privilege enforcement
- Migration preflight validation
- Migration execution and idempotent reruns
- Transaction rollback after migration failure
- Concurrent migration protection
- Controlled disposable database rollback
- Persistent storage preservation
- Logical archive restoration
- Database identity preservation
- SCRAM authentication configuration preservation
- Provisioning-aware PostgreSQL healthchecks
- Docker network isolation
- Gateway and API health endpoints

Repository quality baseline:

- 587 passing automated tests
- 28 passing test suites
- Successful build and typechecking
- Successful ESLint and Prettier checks
- Zero reported npm vulnerabilities at verification

## 18. Remaining limitations

The following require subsequent implementation
or verification:

- Core application database migrations
- Database connection pooling
- PostgreSQL-backed authentication repositories
- Actual API-to-database operations
- Application-specific privilege enforcement
- Attendance record backup and restoration
- Full cluster disaster recovery
- Automated encrypted off-site backups
- Production TLS and server hardening
- Database monitoring and operational alerting
- Container image vulnerability scanning

The current infrastructure is a verified development
foundation, not a production-readiness certification.
