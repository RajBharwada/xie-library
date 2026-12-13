import {
  PersonIdentifierSchema,
  DepartmentSchema,
  AcademicYearSchema,
  DivisionSchema,
} from '@xie-library/shared';

import type { DatabaseQueryable } from '../../lib/database/query.js';

interface PersonRow {
  xie_id: string;
  full_name: string;
  person_type: string;
  department: string;
  year: number | null;
  division: string | null;
  is_active: boolean;
}

interface PersonBase {
  xieId: string;
  fullName: string;
  department: string;
  isActive: boolean;
}

export type AttendancePerson = PersonBase &
  (
    | {
        personType: 'student';
        year: number;
        division: string;
      }
    | {
        personType: 'faculty';
        year: null;
        division: null;
      }
  );

export class PostgresAttendancePersonRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  /**
   * Requires a transaction-bound database interface.
   * The lock must remain held until attendance processing
   * and idempotency persistence have completed.
   */
  async findAndLock(identifier: string): Promise<AttendancePerson | null> {
    const barcode = PersonIdentifierSchema.parse(identifier);

    const result = await this.database.query<PersonRow>(
      `
        SELECT
          xie_id,
          full_name,
          person_type,
          department,
          year,
          division,
          is_active
        FROM public.people
        WHERE xie_id = $1
        FOR UPDATE
      `,
      [barcode],
    );

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];

    if (
      result.rows.length !== 1 ||
      row === undefined ||
      typeof row.full_name !== 'string' ||
      row.full_name.trim().length === 0 ||
      typeof row.is_active !== 'boolean'
    ) {
      throw new Error('ATTENDANCE_PERSON_INVALID_RECORD');
    }

    const base: PersonBase = {
      xieId: PersonIdentifierSchema.parse(row.xie_id),
      fullName: row.full_name,
      department: DepartmentSchema.parse(row.department),
      isActive: row.is_active,
    };

    if (row.person_type === 'student') {
      return {
        ...base,
        personType: 'student',
        year: AcademicYearSchema.parse(row.year),
        division: DivisionSchema.parse(row.division),
      };
    }

    if (row.person_type === 'faculty' && row.year === null && row.division === null) {
      return {
        ...base,
        personType: 'faculty',
        year: null,
        division: null,
      };
    }

    throw new Error('ATTENDANCE_PERSON_INVALID_CLASSIFICATION');
  }
}
