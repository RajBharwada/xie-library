import { isPrivilegeDockerCommand } from './schema-test-privilege-policy.js';
import { isAbsolute, join, normalize } from 'node:path';

const PROJECT = 'xie-library-schema-test';
const CONTAINER = `${PROJECT}-postgres-1`;
const NETWORK = `${PROJECT}_database`;
const IMAGE = `${PROJECT}-api:latest`;

const ID = /^[a-f0-9]{64}$/;
const IMAGE_ID = /^sha256:[a-f0-9]{64}$/;

const PROJECT_FORMAT = '{{index .Config.Labels "com.docker.compose.project"}}';

const VOLUME_FORMAT =
  '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}';

const NETWORK_MEMBERS_FORMAT = '{{range .Containers}}{{println .Name}}{{end}}';

const NAMED_INSPECT_FORMATS = new Set([
  PROJECT_FORMAT,
  VOLUME_FORMAT,
  '{{.State.Health.Status}}',
  '{{len .NetworkSettings.Networks}}',
  '{{.State.Running}}',
  '{{.Id}}',
]);

const PINNED_INSPECT_FORMATS = new Set([...NAMED_INSPECT_FORMATS, '{{.State.StartedAt}}']);

const TEST_FILES = new Set([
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

function equal(actual, expected) {
  return (
    actual.length === expected.length && actual.every((value, index) => value === expected[index])
  );
}

function reject() {
  throw new Error('Unsupported schema-test runtime Docker command');
}

export function validateRuntimeDockerArguments(root, operation, args, pinnedContainerId = '') {
  if (
    typeof root !== 'string' ||
    !isAbsolute(root) ||
    normalize(root) !== root ||
    root === '/' ||
    /[\0\r\n,]/.test(root) ||
    !['runtime', 'privilege', 'outage'].includes(operation) ||
    !Array.isArray(args) ||
    args.some((arg) => typeof arg !== 'string' || arg.includes('\0'))
  ) {
    reject();
  }

  if (
    typeof pinnedContainerId !== 'string' ||
    (pinnedContainerId !== '' && !ID.test(pinnedContainerId))
  ) {
    reject();
  }

  if (args.length === 4 && args[0] === 'inspect' && args[2] === '--format') {
    if (args[1] === CONTAINER && NAMED_INSPECT_FORMATS.has(args[3])) {
      return;
    }

    if (
      pinnedContainerId !== '' &&
      args[1] === pinnedContainerId &&
      PINNED_INSPECT_FORMATS.has(args[3])
    ) {
      return;
    }
  }

  for (const format of ['{{.Internal}}', NETWORK_MEMBERS_FORMAT]) {
    if (equal(args, ['network', 'inspect', NETWORK, '--format', format])) {
      return;
    }
  }

  if (equal(args, ['port', CONTAINER])) {
    return;
  }

  if (pinnedContainerId !== '' && equal(args, ['port', pinnedContainerId])) {
    return;
  }

  if (operation === 'runtime' && equal(args, ['image', 'inspect', IMAGE, '--format', '{{.Id}}'])) {
    return;
  }

  if (
    operation === 'outage' &&
    pinnedContainerId !== '' &&
    (equal(args, ['start', pinnedContainerId]) ||
      equal(args, ['stop', '--time', '30', pinnedContainerId]))
  ) {
    return;
  }

  if (
    operation === 'privilege' &&
    pinnedContainerId !== '' &&
    isPrivilegeDockerCommand(args, pinnedContainerId)
  ) {
    return;
  }

  if (operation === 'runtime' && args[0] === 'run') {
    const imageId = args.at(-6);
    const testPath = args.at(-1);

    if (!IMAGE_ID.test(imageId ?? '')) {
      reject();
    }

    for (const testFile of TEST_FILES) {
      const expected = [
        'run',
        '--rm',
        '--init',
        '--network',
        NETWORK,
        '--read-only',
        '--cap-drop',
        'ALL',
        '--security-opt',
        'no-new-privileges:true',
        '--tmpfs',
        '/tmp:rw,noexec,nosuid,size=64m',
        '--mount',
        `type=bind,src=${join(root, 'apps/api/tests/integration')},dst=/app/apps/api/tests/integration,readonly`,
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
        `/app/apps/api/tests/integration/${testFile}`,
      ];

      if (testPath === expected.at(-1) && equal(args, expected)) {
        return;
      }
    }
  }

  reject();
}
