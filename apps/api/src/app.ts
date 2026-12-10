import Fastify from 'fastify';

import type { FastifyInstance } from 'fastify';

import type { Env } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { registerErrorHandler } from './middleware/error-handler.js';
import { registerSecurity } from './middleware/security.js';
import { healthRoutes } from './routes/health.js';

import { registerAuthentication } from './middleware/authentication.js';

export async function buildApp(env: Env): Promise<FastifyInstance> {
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

    await registerAuthentication(app);

    await app.register(healthRoutes, {
      prefix: '/api',
    });

    await app.ready();

    return app;
  } catch (error) {
    await app.close();

    throw error;
  }
}
