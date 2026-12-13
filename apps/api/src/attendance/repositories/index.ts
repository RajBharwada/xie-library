import type { DatabaseQueryable } from '../../lib/database/query.js';

import { PostgresAttendanceDeviceLockRepository } from './device-lock.repository.js';

import { PostgresAttendancePersonRepository } from './person.repository.js';

import { PostgresAttendanceVisitRepository } from './visit.repository.js';

import { PostgresAttendanceSettingsRepository } from './settings.repository.js';

import { PostgresScanRequestRepository } from './scan-request.repository.js';

export function createAttendanceRepositories(transaction: DatabaseQueryable) {
  return {
    devices: new PostgresAttendanceDeviceLockRepository(transaction),

    people: new PostgresAttendancePersonRepository(transaction),

    visits: new PostgresAttendanceVisitRepository(transaction),

    settings: new PostgresAttendanceSettingsRepository(transaction),

    requests: new PostgresScanRequestRepository(transaction),
  };
}

export type AttendanceRepositories = ReturnType<typeof createAttendanceRepositories>;
