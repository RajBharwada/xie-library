import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  executeSchemaTestDocker,
  executeSchemaTestDockerAsync,
} from './schema-test-runtime-docker.js';

import { verifyRuntimeTarget } from './schema-test-runtime-target.js';
import { loadRuntimeCredentials } from './schema-test-runtime-credentials.js';
import { runRuntimeIntegrationAsync } from './run-runtime-integration.js';
import { createMutationLifecycle } from './schema-test-mutation-lifecycle.js';

import {
  PRIVILEGE_BASELINE_SQL,
  PRIVILEGE_CASES,
  createPrivilegeDockerArguments,
} from './schema-test-privilege-policy.js';

export async function runPrivilegeIntegration(args, dependencies = {}) {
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

  let originalId;

  function checkInterrupted() {
    lifecycle.checkInterrupted();
    dependencies.checkInterrupted?.();
  }

  function verifyTarget() {
    const target = verifyRuntimeTarget((command, pinnedContainerId) => ({
      status: 0,
      stdout: execute({
        operation: 'privilege',
        args: command,
        pinnedContainerId,
      }),
    }));

    if (originalId !== undefined && target.containerId !== originalId) {
      throw new Error('Isolated privilege target changed');
    }

    return target;
  }

  async function sql(statement) {
    verifyTarget();

    return await executeAsync({
      operation: 'privilege',
      pinnedContainerId: originalId,
      args: createPrivilegeDockerArguments(originalId, statement),
    });
  }

  async function verifyBaseline() {
    const result = await sql(PRIVILEGE_BASELINE_SQL);

    if (result.replace(/\n+$/, '') !== 't') {
      throw new Error('Original privilege baseline not verified');
    }
  }

  async function test(filename) {
    checkInterrupted();
    verifyTarget();

    await runTest(filename, {
      execute(request) {
        if (request.pinnedContainerId && request.pinnedContainerId !== originalId) {
          throw new Error('Isolated privilege target changed');
        }

        return execute(request);
      },
      executeAsync(request) {
        if (request.pinnedContainerId !== originalId) {
          throw new Error('Isolated privilege target changed');
        }

        return executeAsync(request);
      },
    });

    await new Promise((resolve) => setImmediate(resolve));

    checkInterrupted();
    verifyTarget();
  }

  await lifecycle.run(async () => {
    loadCredentials();

    originalId = verifyTarget().containerId;

    await verifyBaseline();

    report('PASS: Original privilege baseline verified');

    for (const entry of PRIVILEGE_CASES) {
      checkInterrupted();

      await verifyBaseline();

      lifecycle.armRestoration(async () => {
        await sql(entry.restore);
        await verifyBaseline();
      });

      await sql(entry.change);

      checkInterrupted();

      await test('database-privilege-rejection.integration.mjs');

      await lifecycle.restore();

      checkInterrupted();

      await test('database-privilege-recovery.integration.mjs');

      report(`PASS: ${entry.name}`);
    }

    await verifyBaseline();

    checkInterrupted();
  });

  report('ALL 7 PRIVILEGE REGRESSION SCENARIOS PASSED');
  report('ORIGINAL PRIVILEGE BASELINE RESTORED');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await runPrivilegeIntegration(process.argv.slice(2));
  } catch (error) {
    console.error(
      error.message === 'CRITICAL: Schema-test mutation not restored'
        ? error.message
        : 'Isolated privilege integration failed',
    );

    process.exitCode = 1;
  }
}
