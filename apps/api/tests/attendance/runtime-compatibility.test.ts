import { describe, expectTypeOf, it } from 'vitest';

import type { Database } from '../../src/lib/database/database.js';

import type { AttendanceTransactionRunner } from '../../src/attendance/scan-processing.service.js';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

describe('attendance database runtime compatibility', () => {
  it('accepts the actual database transaction runner', () => {
    expectTypeOf<Database>().toExtend<AttendanceTransactionRunner>();
  });

  it('accepts the actual database query interface', () => {
    expectTypeOf<Database>().toExtend<DatabaseQueryable>();
  });
});
