import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import { validateRuntimeDockerArguments } from './schema-test-runtime-command-policy.js';

import { createRuntimeDockerEnvironment } from './schema-test-runtime-execution-env.js';

import { assertSchemaTestTrustedExecutable } from './schema-test-executable-trust.js';

import { assertSchemaTestDockerConfigDirectory } from './schema-test-docker-config.js';

import { assertSchemaTestDockerPluginTrust } from './schema-test-docker-plugin-trust.js';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));

const DOCKER_HOST = 'unix:///var/run/docker.sock';

export function executeSchemaTestDocker({
  operation,
  args,
  pinnedContainerId = '',
  databaseUrl,
  capture = true,
}) {
  try {
    validateRuntimeDockerArguments(ROOT, operation, args, pinnedContainerId);

    if (typeof capture !== 'boolean') {
      throw new Error();
    }

    const isRun = args[0] === 'run';

    if (isRun !== (databaseUrl !== undefined)) {
      throw new Error();
    }

    const environment = createRuntimeDockerEnvironment(databaseUrl);

    assertSchemaTestTrustedExecutable('node');

    const executable = assertSchemaTestTrustedExecutable('docker');

    const config = assertSchemaTestDockerConfigDirectory();

    assertSchemaTestDockerPluginTrust();

    if (assertSchemaTestDockerConfigDirectory() !== config) {
      throw new Error();
    }

    const result = spawnSync(executable, ['--config', config, '--host', DOCKER_HOST, ...args], {
      cwd: ROOT,
      env: environment,
      shell: false,
      encoding: 'utf8',
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'pipe'],
      timeout: isRun ? 600_000 : 60_000,
      killSignal: 'SIGKILL',
      maxBuffer: 1024 * 1024,
    });

    if (
      result.error ||
      result.signal ||
      result.status !== 0 ||
      (capture && typeof result.stdout !== 'string')
    ) {
      throw new Error();
    }

    return capture ? result.stdout : undefined;
  } catch {
    throw new Error('Isolated schema-test Docker execution failed');
  }
}

export async function executeSchemaTestDockerAsync({
  operation,
  args,
  pinnedContainerId = '',
  databaseUrl,
  capture = true,
  onOutput,
}) {
  try {
    validateRuntimeDockerArguments(ROOT, operation, args, pinnedContainerId);

    if (typeof capture !== 'boolean') {
      throw new Error();
    }

    const isRun = args[0] === 'run';

    if (
      onOutput !== undefined &&
      (typeof onOutput !== 'function' ||
        !capture ||
        !isRun ||
        operation !== 'runtime' ||
        args.at(-1) !== '/app/apps/api/tests/integration/database-outage.integration.mjs')
    ) {
      throw new Error();
    }

    if (isRun !== (databaseUrl !== undefined)) {
      throw new Error();
    }

    const environment = createRuntimeDockerEnvironment(databaseUrl);

    assertSchemaTestTrustedExecutable('node');

    const executable = assertSchemaTestTrustedExecutable('docker');

    const config = assertSchemaTestDockerConfigDirectory();

    assertSchemaTestDockerPluginTrust();

    if (assertSchemaTestDockerConfigDirectory() !== config) {
      throw new Error();
    }

    return await new Promise((resolve, reject) => {
      const child = spawn(executable, ['--config', config, '--host', DOCKER_HOST, ...args], {
        cwd: ROOT,
        env: environment,
        shell: false,
        stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'pipe'],
      });

      const chunks = [];
      let outputBytes = 0;
      let failed = false;

      const timeout = setTimeout(
        () => {
          failed = true;
          child.kill('SIGKILL');
        },
        isRun ? 600_000 : 60_000,
      );

      child.stdout?.on('data', (chunk) => {
        outputBytes += chunk.length;

        if (outputBytes > 1024 * 1024) {
          failed = true;
          child.kill('SIGKILL');
          return;
        }

        chunks.push(chunk);

        if (onOutput !== undefined && !failed) {
          try {
            onOutput(Buffer.from(chunk));
          } catch {
            failed = true;
            child.kill('SIGKILL');
          }
        }
      });

      child.stderr.on('data', () => {});

      child.once('error', () => {
        failed = true;
      });

      child.once('close', (code, signal) => {
        clearTimeout(timeout);

        if (failed || code !== 0 || signal !== null) {
          reject(new Error());
          return;
        }

        resolve(capture ? Buffer.concat(chunks).toString('utf8') : undefined);
      });
    });
  } catch {
    throw new Error('Isolated schema-test Docker execution failed');
  }
}
