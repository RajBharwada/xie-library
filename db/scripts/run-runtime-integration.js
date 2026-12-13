import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  executeSchemaTestDocker,
  executeSchemaTestDockerAsync,
} from './schema-test-runtime-docker.js';

import { verifyRuntimeTarget } from './schema-test-runtime-target.js';

import { loadRuntimeCredentials } from './schema-test-runtime-credentials.js';

import { assertSchemaTestTrustedExecutable } from './schema-test-executable-trust.js';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));

const TEST_DIRECTORY = resolve(ROOT, 'apps/api/tests/integration');

const TEST_FILES = Object.freeze([
  'database-commit.integration.mjs',
  'database-concurrency.integration.mjs',
  'database-failure.integration.mjs',
  'database-identity.integration.mjs',
  'database-outage.integration.mjs',
  'database-privilege-recovery.integration.mjs',
  'database-privilege-rejection.integration.mjs',
  'database-replacement.integration.mjs',
  'database-runtime.integration.mjs',
  'database-shutdown.integration.mjs',
  'database-transaction.integration.mjs',
]);

const IMAGE = 'xie-library-schema-test-api:latest';

function inspectTestFile(filename) {
  let directory = ROOT;

  for (const component of ['apps', 'api', 'tests', 'integration']) {
    directory = resolve(directory, component);

    const info = lstatSync(directory);

    if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o022) !== 0) {
      throw new Error();
    }
  }

  const info = lstatSync(resolve(TEST_DIRECTORY, filename));

  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o022) !== 0) {
    throw new Error();
  }
}

function prepareRuntimeIntegration(
  filename = 'database-runtime.integration.mjs',
  dependencies = {},
) {
  const execute = dependencies.execute ?? executeSchemaTestDocker;
  const loadCredentials = dependencies.loadCredentials ?? loadRuntimeCredentials;
  const validateFile = dependencies.validateFile ?? inspectTestFile;
  const validateNode = dependencies.validateNode ?? assertSchemaTestTrustedExecutable;

  try {
    if (!TEST_FILES.includes(filename)) {
      throw new Error();
    }

    validateNode('node');
    validateFile(filename);

    const { databaseUrl } = loadCredentials();

    function verifyTarget() {
      return verifyRuntimeTarget((args, pinnedContainerId) => ({
        status: 0,
        stdout: execute({
          operation: 'runtime',
          args,
          pinnedContainerId,
        }),
      }));
    }

    const target = verifyTarget();

    const imageId = execute({
      operation: 'runtime',
      args: ['image', 'inspect', IMAGE, '--format', '{{.Id}}'],
    }).replace(/\n+$/, '');

    if (!/^sha256:[a-f0-9]{64}$/.test(imageId)) {
      throw new Error();
    }

    const confirmedTarget = verifyTarget();

    if (confirmedTarget.containerId !== target.containerId) {
      throw new Error();
    }

    validateFile(filename);

    return {
      operation: 'runtime',
      pinnedContainerId: target.containerId,
      databaseUrl,
      capture: false,
      args: [
        'run',
        '--rm',
        '--init',
        '--network',
        target.network,
        '--read-only',
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges:true',
        '--tmpfs',
        '/tmp:rw,noexec,nosuid,size=64m',
        '--mount',
        `type=bind,src=${TEST_DIRECTORY},dst=/app/apps/api/tests/integration,readonly`,
        '--env',
        'DATABASE_URL',
        '--env',
        'NODE_ENV=test',
        '--env',
        'DB_INTEGRATION_TEST=schema-test',
        '--env',
        'TZ=UTC',
        '--entrypoint',
        '/usr/bin/timeout',
        imageId,
        '--signal=TERM',
        '--kill-after=10s',
        '540s',
        'node',
        `/app/apps/api/tests/integration/${filename}`,
      ],
    };
  } catch {
    throw new Error('Isolated runtime integration failed');
  }
}

export function runRuntimeIntegration(
  filename = 'database-runtime.integration.mjs',
  dependencies = {},
) {
  try {
    const request = prepareRuntimeIntegration(filename, dependencies);
    const execute = dependencies.execute ?? executeSchemaTestDocker;
    execute(request);
  } catch {
    throw new Error('Isolated runtime integration failed');
  }
}

export async function runRuntimeIntegrationAsync(
  filename = 'database-runtime.integration.mjs',
  dependencies = {},
) {
  try {
    const request = prepareRuntimeIntegration(filename, dependencies);
    const execute =
      dependencies.executeAsync ?? dependencies.execute ?? executeSchemaTestDockerAsync;

    if (dependencies.onOutput !== undefined) {
      if (
        filename !== 'database-outage.integration.mjs' ||
        typeof dependencies.onOutput !== 'function'
      ) {
        throw new Error();
      }

      request.capture = true;
      request.onOutput = dependencies.onOutput;
    }

    return await execute(request);
  } catch {
    throw new Error('Isolated runtime integration failed');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length > 3) {
      throw new Error();
    }

    runRuntimeIntegration(process.argv[2]);

    console.log('RUNTIME INTEGRATION EXECUTION COMPLETED');
  } catch {
    console.error('Isolated runtime integration failed');
    process.exitCode = 1;
  }
}
