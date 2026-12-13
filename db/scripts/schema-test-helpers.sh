#!/usr/bin/env bash

XIE_SCHEMA_ROOT="$(
  builtin cd -P -- "${BASH_SOURCE[0]%/*}/../.." &&
    builtin pwd -P
)"

dc_schema() {
  /usr/bin/env -i \
    PATH=/usr/bin:/bin \
    LANG=C \
    LC_ALL=C \
    TZ=UTC \
    /usr/bin/node --input-type=module - "$XIE_SCHEMA_ROOT" <<'JS'
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

try {
  const root = process.argv[2];

  const trust = await import(
    pathToFileURL(resolve(root, 'db/scripts/schema-test-executable-trust.js'))
  );

  const config = await import(
    pathToFileURL(resolve(root, 'db/scripts/schema-test-docker-config.js'))
  );

  const plugins = await import(
    pathToFileURL(resolve(root, 'db/scripts/schema-test-docker-plugin-trust.js'))
  );

  const credentials = await import(
    pathToFileURL(resolve(root, 'db/scripts/schema-test-runtime-credentials.js'))
  );

  trust.assertSchemaTestTrustedExecutable('node');
  trust.assertSchemaTestTrustedExecutable('docker');

  config.assertSchemaTestDockerConfigDirectory();
  plugins.assertSchemaTestDockerPluginTrust();
  credentials.loadRuntimeCredentials();
} catch {
  console.error('Schema-test execution prerequisites rejected');
  process.exitCode = 1;
}
JS

  local validation_status=$?

  if (( validation_status != 0 )); then
    return "$validation_status"
  fi

  /usr/bin/env -i \
    PATH=/usr/bin:/bin \
    LANG=C \
    LC_ALL=C \
    TZ=UTC \
    DOCKER_HOST=unix:///var/run/docker.sock \
    /usr/bin/docker \
      --config "$XIE_SCHEMA_ROOT/tmp/schema-test-docker-config" \
      --host unix:///var/run/docker.sock \
      compose \
      --project-directory "$XIE_SCHEMA_ROOT" \
      --file "$XIE_SCHEMA_ROOT/deploy/docker-compose.yml" \
      --env-file "$XIE_SCHEMA_ROOT/.env.schema-test" \
      --project-name xie-library-schema-test \
      "$@"
}

db_schema_bootstrap() {
  dc_schema exec -T postgres sh -c '
    PGPASSWORD="$POSTGRES_PASSWORD" \
    psql -X -w -v ON_ERROR_STOP=1 \
      -h 127.0.0.1 \
      -U library_bootstrap \
      -d "$POSTGRES_DB" "$@"
  ' sh "$@"
}

db_schema_migrate() {
  dc_schema exec -T postgres sh -c '
    PGPASSWORD="$LIBRARY_MIGRATE_PASSWORD" \
    psql -X -w -v ON_ERROR_STOP=1 \
      -h 127.0.0.1 \
      -U library_migrate \
      -d "$POSTGRES_DB" "$@"
  ' sh "$@"
}

db_schema_app() {
  dc_schema exec -T postgres sh -c '
    PGPASSWORD="$LIBRARY_APP_PASSWORD" \
    psql -X -w -v ON_ERROR_STOP=1 \
      -h 127.0.0.1 \
      -U library_app \
      -d "$POSTGRES_DB" "$@"
  ' sh "$@"
}

echo "XIE application schema-test helpers loaded"
