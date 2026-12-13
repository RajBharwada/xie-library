import type { ApplicationDependencies } from '../app.js';

import type { DatabaseQueryable } from '../lib/database/query.js';

import type { SecurityEnv } from '../config/security-env.js';

import { SignedCursorCodec } from '../lib/pagination/signed-cursor.js';

import { PostgresPeopleRepository } from '../people/repositories/postgres-people.repository.js';

import { PeopleDirectoryService } from '../people/services/people-directory.service.js';

import { PostgresVisitHistoryRepository } from '../reporting/repositories/postgres-visit-history.repository.js';

import { VisitHistoryService } from '../reporting/services/visit-history.service.js';

import { PostgresAnalyticsRepository } from '../reporting/repositories/postgres-analytics.repository.js';

import { AnalyticsService } from '../reporting/services/analytics.service.js';

export type CoreManagementDependencies = Required<
  Pick<ApplicationDependencies, 'peopleDirectory' | 'reporting'>
>;

export function createCoreManagement(
  database: DatabaseQueryable,
  security: Pick<SecurityEnv, 'SESSION_SECRET'>,
): CoreManagementDependencies {
  return {
    peopleDirectory: new PeopleDirectoryService(
      new PostgresPeopleRepository(database),
      new SignedCursorCodec(security.SESSION_SECRET, 'people-search'),
    ),

    reporting: {
      visits: new VisitHistoryService(
        new PostgresVisitHistoryRepository(database),
        new SignedCursorCodec(security.SESSION_SECRET, 'visit-history'),
      ),

      analytics: new AnalyticsService(new PostgresAnalyticsRepository(database)),
    },
  };
}
