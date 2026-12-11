# XIE Library Attendance System — Development Setup

## 1. Purpose

This document describes the standard development environment
for the XIE Library Attendance System.

All developers must follow the same runtime versions,
environment conventions, and repository workflow.

## 2. Prerequisites

| Tool             | Requirement                     |
| ---------------- | ------------------------------- |
| Operating system | Linux or Windows with WSL2      |
| Node.js          | 22.23.2                         |
| npm              | 10.x                            |
| Git              | Installed and configured        |
| Docker           | Docker Engine or Docker Desktop |
| Docker Compose   | Compose V2 with include support |
| Editor           | Visual Studio Code              |
| OpenSSL          | Installed                       |

Windows developers should keep the repository inside the
WSL Linux filesystem and use the VS Code WSL extension.

## 3. Clone the repository

Repository access requires an authorized GitHub account.

```bash
mkdir -p ~/Projects
cd ~/Projects

git clone https://github.com/RajBharwada/xie-library.git

cd xie-library
```

## 4. Verify development tools

```bash
node --version
npm --version
git --version
docker --version
docker compose version
openssl version
```

Verify Docker access:

```bash
docker run --rm hello-world
```

## 5. Install project dependencies

Execute from the repository root:

```bash
npm ci
```

Do not create separate package-lock.json files inside
individual workspaces.

The root package-lock.json is the authoritative dependency
lockfile.

## 6. Environment configuration

Create a local environment file if one does not exist:

```bash
test -f .env || cp .env.example .env
chmod 600 .env
```

Generate independent local development passwords:

```bash
openssl rand -hex 32
openssl rand -hex 32
```

Configure the PostgreSQL password and application role
password in .env.

Use the database connection formats:

```dotenv
DATABASE_URL=postgresql://library_app:APP_PASSWORD@postgres:5432/xie_library
MIGRATE_DATABASE_URL=postgresql://library_migrate:MIGRATION_PASSWORD@postgres:5432/xie_library
```

Replace the password placeholders with the corresponding
local credentials.

These connection strings are intended for processes running
inside the Docker network.

The library_app role is not available until database role
initialization has been implemented.

Never commit, publish, or share actual environment secrets.

Verify that Git ignores the environment file:

```bash
git check-ignore -v .env
```

## 7. Infrastructure configuration

| Component            | Configuration             |
| -------------------- | ------------------------- |
| Docker project       | xie-library               |
| Gateway address      | 127.0.0.1:8080            |
| API service          | api:3000                  |
| PostgreSQL service   | postgres:5432             |
| Database             | xie_library               |
| PostgreSQL version   | 16                        |
| Database timezone    | UTC                       |
| Application timezone | Asia/Kolkata              |
| Database volume      | xie-library_postgres_data |

Only the Caddy gateway is published to the host.

PostgreSQL and Fastify do not publish host ports.

## 8. Start the Docker environment

Validate the configuration without displaying secrets:

```bash
docker compose config --quiet
```

Build and start the services:

```bash
docker compose up -d --build --wait
```

Inspect the running services:

```bash
docker compose ps
```

All services should eventually report healthy.

## 9. Verify the environment

Gateway health:

```bash
curl -fsS http://localhost:8080/gateway-health
```

API health:

```bash
curl -fsS http://localhost:8080/api/health
```

Expected API response:

```json
{
  "status": "ok",
  "service": "xie-library-api",
  "timestamp": "UTC ISO timestamp"
}
```

Verify error handling:

```bash
curl -i http://localhost:8080/api/nonexistent
```

Expected status: HTTP 404.

## 10. Native backend development

For backend development without Docker:

```bash
npm run build:shared
npm run dev:api
```

The native API listens on 127.0.0.1:3000 by default.

Verify:

```bash
curl -fsS http://127.0.0.1:3000/api/health
```

The native API does not automatically have access to the
private Docker database network.

## 11. Database access

For local development administration:

```bash
docker compose exec postgres \
  psql -U library_migrate -d xie_library
```

Exit PostgreSQL:

```text
\q
```

The current bootstrap account is temporarily a superuser.

Database role separation must be completed before
database-backed application integration.

Do not use the migration account as the runtime application
database account.

## 12. Logs

View all service logs:

```bash
docker compose logs --tail=100
```

Follow API logs:

```bash
docker compose logs -f api
```

Follow PostgreSQL logs:

```bash
docker compose logs -f postgres
```

Follow gateway logs:

```bash
docker compose logs -f caddy
```

Press Ctrl+C to stop following logs.

## 13. Rebuild after source changes

The current API container runs compiled JavaScript.

Source changes are not automatically synchronized into
the running container.

Rebuild the API:

```bash
docker compose up -d --build --wait api
```

## 14. Stop the environment

Stop containers while retaining them:

```bash
docker compose stop
```

Remove containers and project networks:

```bash
docker compose down
```

Named volumes are retained by default.

WARNING: docker compose down -v removes project volumes
and can permanently delete local database data.

## 15. Quality checks

Before committing backend or infrastructure changes:

```bash
npm run build:shared
npm run build:api
npm run typecheck -w @xie-library/api
npm run lint
npm run format:check
npm test
npm audit
```

Frontend build and migration checks will be added once
their respective foundations are integrated.

## 16. Git workflow

Create a feature branch from the latest main branch:

```bash
git switch main
git pull --ff-only origin main
git switch -c feature/area-description
```

Stage only the intended files:

```bash
git add <changed-files>
git commit -m "feat: describe the change"
git push -u origin HEAD
```

Create a pull request targeting main.

An independent review and successful quality checks are
required before merging.

## 17. Security requirements

- Never commit environment secrets.
- Never use real student records for development testing.
- Never publish PostgreSQL directly to the host.
- Never run the application using the migration database role.
- Never disable security controls merely to resolve errors.
- Never introduce production authentication bypasses.
- Never log raw authentication credentials.
- Never delete database volumes without authorization.

## 18. Current infrastructure limitations

The initial development infrastructure does not yet include:

- React frontend container.
- Database schema migrations.
- Restricted application database role.
- Database-backed API readiness checks.
- Trusted reverse proxy configuration.
- Production HTTPS configuration.
- Production image digest pinning.
- Container operating system vulnerability scanning.

These components will be integrated in subsequent
development phases.

This environment is intended for local development only.
