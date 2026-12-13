import { peopleRoutes } from './routes/people.js';

import { reportingRoutes, type ReportingRoutesOptions } from './routes/reporting.js';

import { settingsRoutes, type SettingsRoutesOptions } from './routes/settings.js';
import type { PeopleRoutesOptions } from './routes/people.js';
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

import { authRoutes, type AuthRoutesOptions } from './routes/auth.js';

import type { AttendanceHttpProcessor } from './attendance/http-processing.js';

export interface ApplicationDependencies extends AuthenticationDependencies {
  peopleDirectory?: PeopleRoutesOptions['directory'];

  reporting?: Pick<ReportingRoutesOptions, 'visits' | 'analytics'>;

  settings?: SettingsRoutesOptions['settings'];

  attendanceProcessor?: AttendanceHttpProcessor;
  staffAuthRoutes?: Pick<AuthRoutesOptions, 'issuance' | 'endpoints'>;
}

export async function buildApp(
  env: Env,
  dependencies: ApplicationDependencies = {},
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
      ...(dependencies.attendanceProcessor === undefined
        ? {}
        : {
            attendanceProcessor: dependencies.attendanceProcessor,
          }),
    });

    if (dependencies.staffAuthRoutes !== undefined) {
      await app.register(authRoutes, {
        issuance: dependencies.staffAuthRoutes.issuance,
        ...(dependencies.staffAuthRoutes.endpoints === undefined
          ? {}
          : { endpoints: dependencies.staffAuthRoutes.endpoints }),
        prefix: '/api/auth',
        appOrigin: env.APP_ORIGIN,
      });
    }

    configureLifecycle?.(app);

    if (dependencies.peopleDirectory !== undefined) {
      await app.register(peopleRoutes, {
        prefix: '/api/people',
        directory: dependencies.peopleDirectory,
      });
    }

    if (dependencies.reporting !== undefined) {
      await app.register(reportingRoutes, {
        prefix: '/api',
        ...dependencies.reporting,
      });
    }

    if (dependencies.settings !== undefined) {
      await app.register(settingsRoutes, {
        prefix: '/api',
        settings: dependencies.settings,
      });
    }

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
