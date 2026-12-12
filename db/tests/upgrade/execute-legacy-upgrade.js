import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import dotenv from 'dotenv';

const container = 'xie-library-legacy-test-postgres-1';

function fail(message) {
  throw new Error(message);
}

function inspect(format) {
  const result = spawnSync('docker', ['inspect', '--format', format, container], {
    encoding: 'utf8',
  });

  if (result.status !== 0) {
    fail('Unable to inspect legacy test container');
  }

  return result.stdout.trim();
}

if (
  inspect('{{index .Config.Labels "com.docker.compose.project"}}') !== 'xie-library-legacy-test'
) {
  fail('Unexpected Docker project');
}

if (
  inspect(
    '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}',
  ) !== 'xie-library-legacy-test_postgres_data'
) {
  fail('Unexpected database volume');
}

const env = dotenv.parse(fs.readFileSync('.env.legacy-test'));

const legacy = dotenv.parse(fs.readFileSync('tmp/database-legacy-test/legacy.env'));

const admin = dotenv.parse(fs.readFileSync('tmp/database-legacy-test/upgrade-admin.env'));

if (
  env.COMPOSE_PROJECT_NAME !== 'xie-library-legacy-test' ||
  env.NODE_ENV !== 'development' ||
  env.POSTGRES_DB !== 'xie_library' ||
  env.POSTGRES_USER !== 'library_bootstrap' ||
  legacy.POSTGRES_USER !== 'library_migrate' ||
  legacy.POSTGRES_PASSWORD !== env.LIBRARY_MIGRATE_PASSWORD
) {
  fail('Unexpected environment configuration');
}

const passwords = [
  env.POSTGRES_PASSWORD,
  env.LIBRARY_MIGRATE_PASSWORD,
  env.LIBRARY_APP_PASSWORD,
  admin.UPGRADE_ADMIN_PASSWORD,
];

if (
  passwords.some((value) => typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) ||
  new Set(passwords).size !== passwords.length
) {
  fail('Invalid or non-independent credentials');
}

function executeSql(user, password, file) {
  const result = spawnSync(
    'docker',
    [
      'exec',
      '-i',
      '-e',
      'PGPASSWORD',
      '-e',
      'POSTGRES_PASSWORD',
      '-e',
      'LIBRARY_MIGRATE_PASSWORD',
      '-e',
      'LIBRARY_APP_PASSWORD',
      '-e',
      'UPGRADE_ADMIN_PASSWORD',
      container,
      'psql',
      '-X',
      '-w',
      '-v',
      'ON_ERROR_STOP=1',
      '-h',
      '127.0.0.1',
      '-U',
      user,
      '-d',
      'xie_library',
    ],
    {
      input: fs.readFileSync(file),
      encoding: 'utf8',
      env: {
        ...process.env,
        PGPASSWORD: password,
        POSTGRES_PASSWORD: env.POSTGRES_PASSWORD,
        LIBRARY_MIGRATE_PASSWORD: env.LIBRARY_MIGRATE_PASSWORD,
        LIBRARY_APP_PASSWORD: env.LIBRARY_APP_PASSWORD,
        UPGRADE_ADMIN_PASSWORD: admin.UPGRADE_ADMIN_PASSWORD,
      },
    },
  );

  if (result.status !== 0) {
    fail(`SQL execution failed: ${file}. ` + 'Inspect database state before retrying.');
  }

  console.log(`PASS: ${file}`);
}

function verifyMaintenanceIsolation() {
  if (inspect('{{.State.Running}}') !== 'true') {
    fail('Legacy test container is not running');
  }

  if (inspect('{{len .NetworkSettings.Networks}}') !== '0') {
    fail('Maintenance network isolation is required');
  }

  if (inspect('{{len .HostConfig.PortBindings}}') !== '0') {
    fail('Published database ports are not permitted');
  }
}

function verifyBackups() {
  const result = spawnSync('sha256sum', ['-c', 'SHA256SUMS'], {
    cwd: 'tmp/database-legacy-test/backups',
    encoding: 'utf8',
  });

  if (result.status !== 0) {
    fail('Pre-upgrade backup integrity verification failed');
  }

  const before = fs.readFileSync('tmp/database-legacy-test/before-upgrade.md5', 'utf8').trim();

  const restored = fs.readFileSync('tmp/database-legacy-test/after-restore.md5', 'utf8').trim();

  if (!/^[a-f0-9]{32}$/.test(before) || before !== restored) {
    fail('Verified restoration evidence is missing');
  }
}

verifyMaintenanceIsolation();
verifyBackups();

const action = process.argv[2];

switch (action) {
  case 'preflight':
    executeSql('library_migrate', legacy.POSTGRES_PASSWORD, 'db/upgrade/legacy-preflight.sql');

    executeSql(
      'library_migrate',
      legacy.POSTGRES_PASSWORD,
      'db/upgrade/legacy-objects-preflight.sql',
    );
    break;

  case 'create-admin':
    executeSql('library_migrate', legacy.POSTGRES_PASSWORD, 'db/upgrade/legacy-preflight.sql');

    executeSql(
      'library_migrate',
      legacy.POSTGRES_PASSWORD,
      'db/upgrade/legacy-objects-preflight.sql',
    );

    executeSql('library_migrate', legacy.POSTGRES_PASSWORD, 'db/upgrade/create-upgrade-admin.sql');
    break;

  case 'upgrade':
    executeSql(
      'library_upgrade_admin',
      admin.UPGRADE_ADMIN_PASSWORD,
      'db/upgrade/legacy-role-upgrade.sql',
    );
    break;

  default:
    fail('Expected preflight, create-admin or upgrade');
}
