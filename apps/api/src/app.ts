import Fastify from 'fastify';

import type { FastifyInstance } from 'fastify';

import type { Env } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { registerErrorHandler } from './middleware/error-handler.js';
import { registerSecurity } from './middleware/security.js';
import { healthRoutes } from './routes/health.js';

import {
  registerAuthentication,
  type AuthenticationDependencies,
} from './middleware/authentication.js';

import { kioskRoutes } from './routes/kiosk.js';

export async function buildApp(
  env: Env,
  dependencies: AuthenticationDependencies = {},
  configureLifecycle?: (app: FastifyInstance) => void,
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: createLogger(env),

    trustProxy: false,

    bodyLimit: 1024 * 1024,

    requestTimeout: 30_000,

    connectionTimeout: 10_000,

    keepAliveTimeout: 5_000,

    requestIdHeader: false,
  });

  try {
    registerErrorHandler(app);

    await registerSecurity(app);

    await registerAuthentication(app, dependencies, 'route');

    await app.register(healthRoutes, {
      prefix: '/api',
    });

    await app.register(kioskRoutes, {
      prefix: '/api/kiosk',
    });

    configureLifecycle?.(app);

    await app.ready();

    return app;
  } catch (error) {
    try {
      await app.close();
    } catch {
      app.log.error(
        { code: 'APPLICATION_SHUTDOWN_FAILED' },
        'Application cleanup failed during startup',
      );
    }

    throw error;
  }
}
