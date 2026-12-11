# XIE Library Attendance System

A secure, self-hosted library attendance and analytics system
for Xavier Institute of Engineering.

## Project Objectives

- Barcode-based library attendance.
- Student and faculty visit tracking.
- Entry-only and entry-exit attendance modes.
- Faculty analytics dashboard.
- Secure authentication and role-based authorization.
- Excel data import and report export.
- Auditing and administrative controls.
- Portable, containerized deployment.

## Technology Stack

| Layer            | Technology                   |
| ---------------- | ---------------------------- |
| Frontend         | React, Vite, TypeScript      |
| Backend          | Node.js, Fastify, TypeScript |
| Database         | PostgreSQL                   |
| Validation       | Zod                          |
| Reverse Proxy    | Caddy                        |
| Containerization | Docker Compose               |
| CI/CD            | GitHub Actions               |

## Team

| Member   | Responsibility                                              |
| -------- | ----------------------------------------------------------- |
| Raj      | Authentication, security, administration and infrastructure |
| Pragya   | Database, data processing and backups                       |
| Mahira   | Kiosk, barcode scanning and attendance                      |
| Nachiket | Dashboard, analytics and reporting                          |

## Development Requirements

See requirements.txt for software prerequisites.

Recommended VS Code extensions are defined in
.vscode/extensions.json.

## Repository Structure

- apps/api: Backend API
- apps/web: React frontend
- packages/shared: Shared schemas and types
- db: Database migrations, seeds and imports
- deploy: Deployment configuration
- docs: Project documentation

## Development Status

Under active development.

## Security

Never commit credentials, environment secrets, database
backups or real student and faculty records.

## Access

Private project for Xavier Institute of Engineering.

## Database Infrastructure

The project uses PostgreSQL 16 with separate administrative,
migration, and application database identities.

Database infrastructure is managed through Docker Compose.

Migration commands:

- `npm run db:migrate:build`
- `npm run db:migrate:check`
- `npm run db:migrate`

For provisioning, migration policies, development database
testing, security controls, and recovery procedures, see:

[Database Infrastructure Runbook](docs/runbooks/database-infrastructure.md)

- [Database Testing Runbook](docs/runbooks/database-testing.md)

## Database upgrade and verification

- [Existing-volume upgrade and recovery](docs/runbooks/database-upgrade.md)
- [Existing-volume upgrade verification](docs/runbooks/database-upgrade-verification.md)
- [Database testing and CI](docs/runbooks/database-testing.md)

Existing PostgreSQL volumes must be inspected before applying
configuration changes that affect database roles.

The consolidated database verification runner is:

    bash db/scripts/run-database-tests.sh --confirm-schema-test

Follow the database testing runbook to prepare the isolated
schema-test environment before executing this command.
