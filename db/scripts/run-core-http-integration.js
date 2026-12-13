import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '../..'));

const runtime = root;
const core = root;

assert.equal(process.cwd(), root);
assert.equal(process.argv.length, 5);

const expectedImage = process.argv[2];
const expectedContainer = process.argv[3];
const evidence = process.argv[4];

assert(/^sha256:[a-f0-9]{64}$/.test(expectedImage));
assert(/^[a-f0-9]{64}$/.test(expectedContainer));

assert.equal(realpathSync(evidence), evidence);
assert.equal(dirname(evidence), resolve(root, 'tmp'));
assert(/^core-management-live\.[A-Za-z0-9]+$/.test(evidence.split('/').at(-1)));

const evidenceStat = statSync(evidence);

assert(evidenceStat.isDirectory());
assert.equal(evidenceStat.uid, process.getuid());
assert.equal(evidenceStat.mode & 0o777, 0o700);

const load = (name) => import(pathToFileURL(resolve(runtime, 'db/scripts', name)));

const trust = await load('schema-test-executable-trust.js');
const config = await load('schema-test-docker-config.js');
const plugins = await load('schema-test-docker-plugin-trust.js');
const credentials = await load('schema-test-runtime-credentials.js');
const target = await load('schema-test-runtime-target.js');
const runtimeDocker = await load('schema-test-runtime-docker.js');

trust.assertSchemaTestTrustedExecutable('node');

const docker = trust.assertSchemaTestTrustedExecutable('docker');

const directory = config.assertSchemaTestDockerConfigDirectory();

plugins.assertSchemaTestDockerPluginTrust();

const { databaseUrl } = credentials.loadRuntimeCredentials();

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

  assert(!result.error);
  assert(!result.signal);
  assert.equal(result.status, 0);

  return result.stdout.trim();
}

function verifyTarget() {
  const verified = target.verifyRuntimeTarget((args, pinnedContainerId) => ({
    status: 0,
    stdout: runtimeDocker.executeSchemaTestDocker({
      operation: 'runtime',
      args,
      pinnedContainerId,
    }),
  }));

  assert.equal(verified.containerId, expectedContainer);
}

verifyTarget();

assert.equal(query(['image', 'inspect', expectedImage, '--format', '{{.Id}}']), expectedImage);

const testFile = resolve(core, 'apps/api/tests/integration/core-management-http.integration.mjs');

assert.equal(realpathSync(testFile), testFile);
assert(statSync(testFile).isFile());

const fixtures = readFileSync(resolve(evidence, 'fixtures.log'), 'utf8').trim().split(/\r?\n/);

assert.equal(fixtures.length, 4);
assert.equal(new Set(fixtures).size, 4);

for (const fixture of fixtures) {
  assert(/^[a-f0-9]{8}-[a-f0-9]{4}-4[0-9a-f]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(fixture));
}

const name = `xie-core-http-${randomUUID()}`;

writeFileSync(resolve(evidence, 'container-name.log'), `${name}\n`, {
  mode: 0o600,
  flag: 'wx',
});

const result = spawnSync(
  docker,
  [
    ...prefix,
    'run',
    '--rm',
    '--init',
    '--pull',
    'never',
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
    `type=bind,src=${testFile},dst=/app/apps/api/tests/integration/core-management-http.integration.mjs,readonly`,
    '--env',
    'DATABASE_URL',
    '--env',
    'XIE_FIXTURE_A_ID',
    '--env',
    'XIE_FIXTURE_B_ID',
    '--env',
    'XIE_FIXTURE_C_ID',
    '--env',
    'XIE_FIXTURE_D_ID',
    '--env',
    'NODE_ENV=test',
    '--env',
    'DB_INTEGRATION_TEST=schema-test',
    '--env',
    'TZ=UTC',
    '--entrypoint',
    '/usr/bin/timeout',
    expectedImage,
    '--signal=TERM',
    '--kill-after=5s',
    '90s',
    '/usr/local/bin/node',
    '/app/apps/api/tests/integration/core-management-http.integration.mjs',
  ],
  {
    env: {
      ...baseEnv,
      DATABASE_URL: databaseUrl,
      XIE_FIXTURE_A_ID: fixtures[0],
      XIE_FIXTURE_B_ID: fixtures[1],
      XIE_FIXTURE_C_ID: fixtures[2],
      XIE_FIXTURE_D_ID: fixtures[3],
    },
    stdio: ['ignore', 'inherit', 'pipe'],
    encoding: 'utf8',
    timeout: 120000,
    killSignal: 'SIGKILL',
    maxBuffer: 1048576,
  },
);

for (const line of String(result.stderr ?? '').split(/\r?\n/)) {
  if (
    /^FAILED_AFTER_CHECK=\d+$/.test(line) ||
    /^CORE_HTTP_FAILURE_LINE=\d+$/.test(line) ||
    /^CORE_HTTP_FAILURE_COLUMN=\d+$/.test(line) ||
    /^CORE_HTTP_FAILURE_KIND=(ASSERTION|RUNTIME)$/.test(line) ||
    line === 'LIVE_CORE_HTTP_RUNTIME_FAILED' ||
    line === 'CORE_HTTP_RUNTIME_CLEANUP_REQUIRED'
  ) {
    console.error(line);
  }
}

assert.equal(
  query(['ps', '-a', '--filter', `name=^/${name}$`, '--format', '{{.Names}}']),
  '',
  'Integration container remains present',
);

verifyTarget();

console.log('CORE_HTTP_POST_EXECUTION_TARGET_VERIFIED');

if (result.error || result.signal || result.status !== 0) {
  console.error('LIVE_CORE_HTTP_CONTAINER_EXECUTION_FAILED');
  console.error(`CONTAINER_EXIT_STATUS=${result.status}`);
  process.exitCode = 1;
} else {
  console.log('LIVE_CORE_HTTP_CONTAINER_EXECUTION_PASSED');
}
