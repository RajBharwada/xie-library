import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';

const envPath = fileURLToPath(new URL('../../.env', import.meta.url));

const accounts = Object.freeze({
  library_bootstrap: 'POSTGRES_PASSWORD',
  library_migrate: 'LIBRARY_MIGRATE_PASSWORD',
  library_app: 'LIBRARY_APP_PASSWORD',
});

const [role, transport, ...args] = process.argv.slice(2);

if (!Object.hasOwn(accounts, role) || !['tcp', 'socket'].includes(transport)) {
  console.error('Invalid database helper arguments');
  process.exit(1);
}

const { parsed, error } = dotenv.config({
  path: envPath,
  processEnv: {},
});

if (error || !parsed) {
  console.error('Unable to read database configuration');
  process.exit(1);
}

const password = parsed[accounts[role]];

if (!password) {
  console.error('Required database credential is missing');
  process.exit(1);
}

const host = transport === 'tcp' ? '127.0.0.1' : '/var/run/postgresql';

const result = spawnSync(
  'docker',
  [
    'exec',
    '-i',
    '-e',
    'PGPASSWORD',
    'xie-library-postgres-1',
    'psql',
    '-X',
    '-w',
    '-v',
    'ON_ERROR_STOP=1',
    '-h',
    host,
    '-U',
    role,
    '-d',
    'xie_library',
    ...args,
  ],
  {
    env: {
      ...process.env,
      PGPASSWORD: password,
    },
    stdio: 'inherit',
  },
);

if (result.error) {
  console.error('Database helper execution failed');
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
