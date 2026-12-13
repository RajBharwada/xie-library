import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

import {
  executeSchemaTestDocker,
  executeSchemaTestDockerAsync,
} from './schema-test-runtime-docker.js';

import { verifyRuntimeTarget } from './schema-test-runtime-target.js';
import { loadRuntimeCredentials } from './schema-test-runtime-credentials.js';
import { createMutationLifecycle } from './schema-test-mutation-lifecycle.js';
import { createOutageMarkerCoordinator } from './schema-test-outage-markers.js';
import { runRuntimeIntegrationAsync } from './run-runtime-integration.js';

const PROJECT = 'xie-library-schema-test';
const CONTAINER = `${PROJECT}-postgres-1`;
const VOLUME = `${PROJECT}_postgres_data`;
const NETWORK = `${PROJECT}_database`;

export async function runOutageIntegration(args, dependencies = {}) {
  if (!Array.isArray(args) || args.length !== 1 || args[0] !== '--confirm-schema-test') {
    throw new Error('Explicit schema-test confirmation required');
  }

  const execute = dependencies.execute ?? executeSchemaTestDocker;

  const executeAsync =
    dependencies.executeAsync ?? dependencies.execute ?? executeSchemaTestDockerAsync;

  const loadCredentials = dependencies.loadCredentials ?? loadRuntimeCredentials;

  const runTest = dependencies.runTest ?? runRuntimeIntegrationAsync;

  const report = dependencies.report ?? console.log;

  const lifecycle = createMutationLifecycle({
    signalSource: dependencies.signalSource ?? process,
    report,
  });

  const markers = createOutageMarkerCoordinator();

  let originalId;
  let originalStartedAt;
  let runtime;
  let runtimeFailed = false;

  function checkInterrupted() {
    lifecycle.checkInterrupted();
    dependencies.checkInterrupted?.();
  }

  function query(command, pinnedContainerId = '') {
    return execute({
      operation: 'outage',
      args: command,
      pinnedContainerId,
    }).replace(/\n+$/, '');
  }

  function inspect(format) {
    return query(['inspect', originalId, '--format', format], originalId);
  }

  function verifyIdentity() {
    if (query(['inspect', CONTAINER, '--format', '{{.Id}}']) !== originalId) {
      throw new Error('Isolated outage target changed');
    }

    if (
      inspect('{{index .Config.Labels "com.docker.compose.project"}}') !== PROJECT ||
      inspect(
        '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}',
      ) !== VOLUME ||
      query(['network', 'inspect', NETWORK, '--format', '{{.Internal}}'], originalId) !== 'true' ||
      query(['port', originalId], originalId) !== ''
    ) {
      throw new Error('Isolated outage identity rejected');
    }
  }

  async function mutate(command) {
    verifyIdentity();

    await executeAsync({
      operation: 'outage',
      args: command,
      pinnedContainerId: originalId,
    });
  }

  async function waitHealthy() {
    const deadline = performance.now() + 90_000;

    while (performance.now() < deadline) {
      verifyIdentity();

      if (
        inspect('{{.State.Running}}') === 'true' &&
        inspect('{{.State.Health.Status}}') === 'healthy'
      ) {
        return;
      }

      await delay(1000);
    }

    throw new Error('PostgreSQL health recovery timed out');
  }

  async function restore() {
    verifyIdentity();

    if (inspect('{{.State.Running}}') !== 'true') {
      await mutate(['start', originalId]);
    }

    await waitHealthy();
    verifyIdentity();
  }

  function verifyBaseline() {
    const target = verifyRuntimeTarget((command, pinnedContainerId) => ({
      status: 0,
      stdout: execute({
        operation: 'outage',
        args: command,
        pinnedContainerId,
      }),
    }));

    if (originalId !== undefined && target.containerId !== originalId) {
      throw new Error('Isolated outage target changed');
    }

    return target;
  }

  try {
    await lifecycle.run(async () => {
      loadCredentials();

      originalId = verifyBaseline().containerId;
      originalStartedAt = inspect('{{.State.StartedAt}}');

      checkInterrupted();

      runtime = Promise.resolve()
        .then(() =>
          runTest('database-outage.integration.mjs', {
            execute(request) {
              if (request.pinnedContainerId && request.pinnedContainerId !== originalId) {
                throw new Error('Isolated outage target changed');
              }

              return execute(request);
            },

            executeAsync(request) {
              if (request.pinnedContainerId !== originalId) {
                throw new Error('Isolated outage target changed');
              }

              return executeAsync(request);
            },

            onOutput: markers.push,
          }),
        )
        .then(() => {
          markers.finish(true);
        })
        .catch(() => {
          runtimeFailed = true;

          try {
            markers.finish(false);
          } catch {
            // Coordinator already rejected the output.
          }
        });

      await markers.waitFor('OUTAGE_READY', 60_000, checkInterrupted);

      verifyIdentity();
      checkInterrupted();

      lifecycle.armRestoration(restore);

      await mutate(['stop', '--time', '30', originalId]);

      verifyIdentity();

      if (inspect('{{.State.Running}}') !== 'false') {
        throw new Error('PostgreSQL outage not established');
      }

      report('ISOLATED POSTGRESQL STOPPED');

      await markers.waitFor('OUTAGE_CONFIRMED', 60_000, checkInterrupted);

      await lifecycle.restore();

      report('ISOLATED POSTGRESQL RESTORED');

      checkInterrupted();

      await markers.waitFor('OUTAGE_TEST_COMPLETED', 120_000, checkInterrupted);

      await runtime;

      if (runtimeFailed || !markers.isComplete()) {
        throw new Error('Outage runtime execution failed');
      }

      verifyBaseline();

      if (inspect('{{.State.StartedAt}}') === originalStartedAt) {
        throw new Error('PostgreSQL restart not verified');
      }

      checkInterrupted();
    });
  } finally {
    if (runtime !== undefined) {
      await runtime;
    }
  }

  report('SAME POSTGRESQL CONTAINER AND VOLUME VERIFIED');
  report('COMPLETE OUTAGE AND RECOVERY VERIFIED');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await runOutageIntegration(process.argv.slice(2));
  } catch (error) {
    console.error(
      error.message === 'CRITICAL: Schema-test mutation not restored'
        ? error.message
        : 'Isolated outage integration failed',
    );

    process.exitCode = 1;
  }
}
