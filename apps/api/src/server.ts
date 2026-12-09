import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';

import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';

async function start(): Promise<void> {
  dotenv.config({
    path: fileURLToPath(new URL('../../../.env', import.meta.url)),
  });

  const env = loadEnv();

  const app = await buildApp(env);

  let shuttingDown = false;

  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;

    app.log.info({ signal }, 'Server shutdown initiated');

    const timeout = setTimeout(() => {
      process.exit(1);
    }, 10_000);

    timeout.unref();

    try {
      await app.close();

      app.log.info('Server shutdown completed');

      process.exitCode = 0;
    } catch {
      app.log.error('Server shutdown failed');

      process.exitCode = 1;
    } finally {
      clearTimeout(timeout);
    }
  }

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });

  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    await app.listen({
      host: env.API_HOST,
      port: env.API_PORT,
    });
  } catch (error) {
    await app.close();

    throw error;
  }
}

start().catch((error: unknown) => {
  let code = 'UNKNOWN_ERROR';

  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    code = error.code;
  }

  console.error({
    event: 'api_startup_failed',
    errorType: error instanceof Error ? error.name : 'UnknownError',
    code,
  });

  process.exitCode = 1;
});
