import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();

const load = (name) => import(pathToFileURL(resolve(root, 'db/scripts', name)));

const trust = await load('schema-test-executable-trust.js');
const config = await load('schema-test-docker-config.js');
const plugins = await load('schema-test-docker-plugin-trust.js');
const credentials = await load('schema-test-runtime-credentials.js');

trust.assertSchemaTestTrustedExecutable('node');

const docker = trust.assertSchemaTestTrustedExecutable('docker');
const directory = config.assertSchemaTestDockerConfigDirectory();

plugins.assertSchemaTestDockerPluginTrust();

const { databaseUrl } = credentials.loadRuntimeCredentials();

const expectedId = process.argv[3];

assert(/^[a-f0-9]{64}$/.test(expectedId));

assert.equal(process.argv.length, 4);

const baseEnv = {
  PATH: '/usr/bin:/bin',
  LANG: 'C',
  LC_ALL: 'C',
  TZ: 'UTC',
};

const prefix = ['--config', directory, '--host', 'unix:///var/run/docker.sock'];

function query(args) {
  const result = spawnSync(docker, [...prefix, ...args], {
    env: baseEnv,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 30000,
    killSignal: 'SIGKILL',
    maxBuffer: 1048576,
  });

  if (result.error || result.signal || result.status !== 0) {
    throw new Error('Docker verification command failed');
  }

  return result.stdout.trim();
}

const image = query([
  'image',
  'inspect',
  'xie-library-schema-test-attendance-api:latest',
  '--format',
  '{{.Id}}',
]);

assert(/^sha256:[a-f0-9]{64}$/.test(image));

assert.equal(image, process.argv[2]);

assert.equal(
  query(['inspect', 'xie-library-schema-test-postgres-1', '--format', '{{.Id}}']),
  expectedId,
);

const fixtureA = randomUUID();
const fixtureB = randomUUID();
const name = `xie-attendance-transaction-${randomUUID()}`;

const evidence = process.env.XIE_HTTP_EVIDENCE;

assert(evidence);

writeFileSync(resolve(evidence, 'fixtures.log'), `${fixtureA}\n${fixtureB}\n`, {
  mode: 0o600,
  flag: 'wx',
});

writeFileSync(resolve(evidence, 'container-name.log'), `${name}\n`, { mode: 0o600, flag: 'wx' });

const target = await load('schema-test-runtime-target.js');
const runtimeDocker = await load('schema-test-runtime-docker.js');

const verified = target.verifyRuntimeTarget((args) => ({
  status: 0,
  stdout: runtimeDocker.executeSchemaTestDocker({
    operation: 'runtime',
    args,
    pinnedContainerId: expectedId,
  }),
}));

assert.equal(verified.containerId, expectedId);

const result = spawnSync(
  docker,
  [
    ...prefix,
    'run',
    '--rm',
    '--init',
    '--name',
    name,
    '--network',
    'xie-library-schema-test_database',
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges:true',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,size=64m',
    '--mount',
    `type=bind,src=${root}/apps/api/tests/integration,dst=/app/apps/api/tests/integration,readonly`,
    '--env',
    'DATABASE_URL',
    '--env',
    'XIE_FIXTURE_A_ID',
    '--env',
    'XIE_FIXTURE_B_ID',
    '--env',
    'NODE_ENV=test',
    '--env',
    'DB_INTEGRATION_TEST=schema-test',
    '--env',
    'TZ=UTC',
    '--entrypoint',
    '/usr/bin/timeout',
    image,
    '--signal=TERM',
    '--kill-after=5s',
    '90s',
    '/usr/local/bin/node',
    '/app/apps/api/tests/integration/attendance-transaction.integration.mjs',
  ],
  {
    env: {
      ...baseEnv,
      DATABASE_URL: databaseUrl,
      XIE_FIXTURE_A_ID: fixtureA,
      XIE_FIXTURE_B_ID: fixtureB,
    },
    stdio: ['ignore', 'inherit', 'pipe'],
    maxBuffer: 1048576,
    timeout: 120000,
    killSignal: 'SIGKILL',
  },
);

const diagnostic = String(result.stderr ?? '');

for (const line of diagnostic.split(/\r?\n/)) {
  if (
    line === 'LIVE KIOSK HTTP INTEGRATION FAILED' ||
    line === 'API_GRACEFUL_SHUTDOWN_FAILED' ||
    /^FAILED_AFTER_CHECK=\d+$/.test(line) ||
    /^API_PROCESS_(EXITED|SPAWN_FAILED)=(true|false)$/.test(line) ||
    /^API_PROCESS_EXIT_CODE=(null|\d+)$/.test(line) ||
    /^API_PROCESS_EXIT_SIGNAL=(null|SIG[A-Z0-9]+)$/.test(line) ||
    /^FAILURE_CATEGORY=(API_PROCESS_SPAWN_FAILED|API_PROCESS_EXITED_BEFORE_READINESS|API startup deadline exceeded|HTTP_OR_DATABASE_ASSERTION_FAILED)$/.test(
      line,
    )
  ) {
    console.error(line);
  }
}

if (result.error || result.signal || result.status !== 0) {
  console.error('LIVE_HTTP_CONTAINER_EXECUTION_FAILED');
  process.exitCode = 1;
}
