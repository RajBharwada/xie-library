import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import dotenv from 'dotenv';

const container = 'xie-library-legacy-test-postgres-1';

function inspect(format) {
  const result = spawnSync('docker', ['inspect', '--format', format, container], {
    encoding: 'utf8',
  });

  if (result.status !== 0) {
    throw new Error('Container inspection failed');
  }

  return result.stdout.trim();
}

if (
  inspect('{{index .Config.Labels "com.docker.compose.project"}}') !== 'xie-library-legacy-test' ||
  inspect(
    '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}',
  ) !== 'xie-library-legacy-test_postgres_data' ||
  inspect('{{len .NetworkSettings.Networks}}') !== '0'
) {
  throw new Error('Unexpected maintenance target');
}

const env = dotenv.parse(fs.readFileSync('.env.legacy-test'));

if (
  env.COMPOSE_PROJECT_NAME !== 'xie-library-legacy-test' ||
  env.NODE_ENV !== 'development' ||
  env.POSTGRES_USER !== 'library_bootstrap' ||
  env.POSTGRES_DB !== 'xie_library'
) {
  throw new Error('Unexpected environment');
}

const passwords = {
  library_bootstrap: env.POSTGRES_PASSWORD,
  library_migrate: env.LIBRARY_MIGRATE_PASSWORD,
  library_app: env.LIBRARY_APP_PASSWORD,
};

const role = process.argv[2];

if (!Object.hasOwn(passwords, role)) {
  throw new Error('Unsupported database identity');
}

if (!/^[a-f0-9]{64}$/.test(passwords[role] ?? '')) {
  throw new Error('Invalid database credential');
}

const result = spawnSync(
  'docker',
  [
    'exec',
    '-i',
    '-e',
    'PGPASSWORD',
    container,
    'psql',
    '-X',
    '-w',
    '-v',
    'ON_ERROR_STOP=1',
    '-h',
    '127.0.0.1',
    '-U',
    role,
    '-d',
    'xie_library',
    ...process.argv.slice(3),
  ],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      PGPASSWORD: passwords[role],
    },
  },
);

process.exitCode = result.status ?? 1;
