# XIE Library Attendance System — Docker Troubleshooting

## 1. Initial diagnostics

Execute from the repository root:

```bash
docker --version
docker compose version
docker compose config --quiet
docker compose ps -a
docker compose images
docker compose logs --tail=50
```

Never share resolved environment configuration or
unredacted container environment variables.

## 2. Docker daemon unavailable

Symptoms:

- Cannot connect to the Docker daemon.
- Docker socket connection refused.

Linux diagnostics:

```bash
systemctl status docker --no-pager
```

Start Docker if required:

```bash
sudo systemctl start docker
```

Windows developers should verify that Docker Desktop
is running and WSL integration is enabled.

## 3. Docker permission denied

Check current group membership:

```bash
id
groups
```

If authorized, add the current Linux user to the Docker group:

```bash
sudo usermod -aG docker "$USER"
```

Log out and log back in before retrying.

Membership in the Docker group provides root-equivalent
access to the host.

Never make the Docker socket world-writable.

## 4. Port already in use

Inspect relevant host ports:

```bash
sudo ss -ltnp | grep -E ':(3000|5173|5432|8080)\b'
```

Inspect running containers:

```bash
docker ps
```

Identify the conflicting process before stopping anything.

The standard Docker gateway uses port 8080.

The API and PostgreSQL do not require published host ports.

If a different gateway port is required, update GATEWAY_PORT
and APP_ORIGIN consistently in the local environment file.

## 5. Invalid Compose configuration

Validate:

```bash
docker compose config --quiet
```

Inspect service definitions:

```bash
docker compose config --services
docker compose config --networks
docker compose config --volumes
```

Expected services:

- api
- caddy
- postgres

Expected networks:

- gateway
- database

Expected volumes:

- postgres_data
- caddy_data
- caddy_config

Avoid sharing plain docker compose config output because
it may contain resolved credentials.

## 6. API image build failure

Run:

```bash
docker compose build api
```

For detailed build output:

```bash
docker compose --progress=plain build api
```

Verify:

- Node.js image availability.
- Internet and registry connectivity.
- Workspace package manifests.
- Root package-lock.json.
- TypeScript compilation.
- Dockerfile paths.

Run native compilation to isolate application errors:

```bash
npm ci
npm run build:shared
npm run build:api
```

Do not delete the package lockfile to bypass
dependency resolution errors.

## 7. API container unhealthy

Inspect status:

```bash
docker compose ps api
docker compose logs --tail=100 api
```

Inspect the health check:

```bash
docker inspect \
  --format '{{json .State.Health}}' \
  "$(docker compose ps -q api)"
```

Test the internal health endpoint:

```bash
docker compose exec -T api node -e '
fetch("http://127.0.0.1:3000/api/health")
  .then(async response => {
    console.log(response.status);
    console.log(await response.text());
    process.exitCode = response.ok ? 0 : 1;
  })
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
'
```

The API must bind to 0.0.0.0 inside Docker.

## 8. PostgreSQL container unhealthy

Inspect logs:

```bash
docker compose logs --tail=100 postgres
```

Check readiness:

```bash
docker compose exec postgres \
  pg_isready -U library_migrate -d xie_library
```

Verify database access:

```bash
docker compose exec postgres \
  psql -U library_migrate -d xie_library \
  -c "SELECT current_database(), current_user;"
```

Inspect the persistent volume:

```bash
docker volume inspect xie-library_postgres_data
```

Never delete the database volume as the first
troubleshooting step.

## 9. Database authentication failure

Check:

- Correct database name.
- Correct role name.
- Correct password.
- Role existence.
- Database hostname.
- Database permissions.
- Existing persistent volume initialization.

PostgreSQL initialization environment variables are applied
when an empty database volume is initialized.

Changing POSTGRES_PASSWORD in .env does not automatically
change the password of an existing database role.

Use an authorized database administration procedure to
change existing role passwords.

## 10. Database hostname cannot be resolved

The hostname postgres is a Docker service name.

It is normally resolvable only by containers connected
to the database network.

Inspect network membership:

```bash
docker network inspect xie-library_database \
  --format '{{range .Containers}}{{println .Name}}{{end}}'
```

The API and PostgreSQL should share this network.

Do not publish PostgreSQL to the host merely to bypass
the intended network architecture.

## 11. Caddy returns HTTP 502

Check API availability:

```bash
docker compose ps api
docker compose logs --tail=50 api
```

Check Caddy logs:

```bash
docker compose logs --tail=50 caddy
```

Verify the gateway network:

```bash
docker network inspect xie-library_gateway \
  --format '{{range .Containers}}{{println .Name}}{{end}}'
```

Both Caddy and the API must belong to the gateway network.

Validate the Caddy configuration:

```bash
docker compose exec -T caddy \
  caddy validate \
  --config /etc/caddy/Caddyfile \
  --adapter caddyfile
```

## 12. Unexpected HTTP 404

Verify the requested path:

```bash
curl -i http://localhost:8080/api/health
```

The reverse proxy must preserve the /api prefix.

Use Caddy handle rather than handle_path when forwarding
the current API routes.

## 13. Source changes not reflected

The current API image does not provide hot reload.

Rebuild and recreate the API service:

```bash
docker compose up -d --build --wait api
```

If a build cache issue is suspected:

```bash
docker compose build --no-cache api
docker compose up -d --wait api
```

## 14. Bash history expansion error

Symptoms:

```text
bash: event not found
node: -e requires an argument
```

This can occur when JavaScript containing an exclamation
mark is placed inside a double-quoted Bash argument.

Use single quotes around the JavaScript argument or avoid
the exclamation mark.

## 15. Read-only filesystem errors

The API container intentionally uses a read-only
root filesystem.

Verify:

```bash
docker inspect \
  --format '{{.HostConfig.ReadonlyRootfs}}' \
  "$(docker compose ps -q api)"
```

Temporary writable storage is available at /tmp.

Do not disable the read-only filesystem without reviewing
the application's storage requirements.

## 16. Container disk usage

Inspect Docker storage:

```bash
docker system df
docker system df -v
```

Do not execute destructive cleanup commands without
reviewing their effects.

Avoid indiscriminate volume pruning.

## 17. Restart the environment

Restart services:

```bash
docker compose restart
```

Recreate the environment while retaining named volumes:

```bash
docker compose down
docker compose up -d --build --wait
```

Never add the -v option unless database deletion is
explicitly intended and authorized.

## 18. Reporting an issue

Include:

- Operating system.
- Git branch.
- Current commit hash.
- Docker and Compose versions.
- Exact failing command.
- Relevant sanitized error output.
- Expected behavior.
- Actual behavior.
- Troubleshooting already attempted.

Useful commands:

```bash
git branch --show-current
git rev-parse --short HEAD
docker --version
docker compose version
docker compose ps -a
```

Remove passwords, authentication tokens, session identifiers,
personal information, and database connection credentials
before sharing logs.
