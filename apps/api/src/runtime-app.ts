import { PostgresAttendanceSettingsRepository } from './attendance/repositories/settings.repository.js';
import {
  AttendanceScanProcessingService,
  type AttendanceTransactionRunner,
} from './attendance/scan-processing.service.js';

import { IdentifierAttendancePolicy } from './attendance/identifier-policy.js';

import { UnapprovedAttendancePolicy } from './attendance/policy.js';

import type { FastifyInstance } from 'fastify';

import type { Env } from './config/env.js';
import type { DatabaseEnv } from './config/database-env.js';
import type { DatabaseQueryable } from './lib/database/query.js';
import type { DatabasePoolLogger } from './lib/database/pool.js';

import { buildApp, type ApplicationDependencies } from './app.js';
import { createDatabase } from './lib/database/database.js';
import { PostgresKioskDeviceRepository } from './auth/repositories/postgres-kiosk.repository.js';

export interface RuntimeDatabase extends DatabaseQueryable, AttendanceTransactionRunner {
  initialize(): Promise<void>;
  close(): Promise<void>;
}

export type RuntimeDatabaseFactory = (
  env: DatabaseEnv,
  logger: DatabasePoolLogger,
) => RuntimeDatabase;

export type RuntimeAuthenticationDependencies = Required<
  Pick<ApplicationDependencies, 'staffAuthentication' | 'staffAuthRoutes'>
> &
  Pick<ApplicationDependencies, 'peopleDirectory' | 'reporting'>;

export type RuntimeAuthenticationFactory = (
  database: RuntimeDatabase,
  env: Env,
) => RuntimeAuthenticationDependencies;

export interface RuntimeAppDependencies {
  authenticationFactory?: RuntimeAuthenticationFactory;

  databaseFactory?: RuntimeDatabaseFactory;
}

export async function buildRuntimeApp(
  env: Env,
  databaseEnv: DatabaseEnv,
  logger: DatabasePoolLogger,
  dependencies: RuntimeAppDependencies = {},
): Promise<FastifyInstance> {
  const databaseFactory = dependencies.databaseFactory ?? createDatabase;
  const database = databaseFactory(databaseEnv, logger);

  let shutdown: Promise<void> | undefined;

  function closeDatabase(): Promise<void> {
    shutdown ??= Promise.resolve().then(() => database.close());

    return shutdown;
  }

  let app: FastifyInstance | undefined;

  try {
    await database.initialize();

    const authentication = dependencies.authenticationFactory?.(database, env);

    app = await buildApp(
      env,
      {
        settings: new PostgresAttendanceSettingsRepository(database),

        ...authentication,
        kioskDevices: new PostgresKioskDeviceRepository(database),
        attendanceProcessor: new AttendanceScanProcessingService(
          database,
          new IdentifierAttendancePolicy(new UnapprovedAttendancePolicy()),
        ),
      },
      (instance) => {
        instance.addHook('onClose', async () => {
          await closeDatabase();
        });
      },
    );

    return app;
  } catch (error) {
    if (app !== undefined) {
      try {
        await app.close();
      } catch {
        logger.error(
          { code: 'APPLICATION_SHUTDOWN_FAILED' },
          'Application cleanup failed during startup',
        );
      }
    }

    try {
      await closeDatabase();
    } catch {
      logger.error({ code: 'DATABASE_SHUTDOWN_FAILED' }, 'Database cleanup failed during startup');
    }

    throw error;
  }
}
