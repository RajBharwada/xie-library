import {
  AttendanceModeSchema,
  PersonIdentifierSchema,
  UtcTimestampSchema,
  VisitIdSchema,
  type LibrarySettings,
} from '@xie-library/shared';

import type { DatabaseQueryable } from '../../lib/database/query.js';

import type { AttendancePerson } from './person.repository.js';

interface VisitRow {
  id: string;
  entry_at: string;
  exit_at: string | null;
  mode: string;
  auto_closed: boolean;
}

export interface AttendanceVisitState {
  id: string;
  entryAt: string;
  exitAt: string | null;
  mode: LibrarySettings['scanMode'];
  autoClosed: boolean;
}

const VISIT_PROJECTION = `
  id::text AS id,
  to_char(
    entry_at AT TIME ZONE 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
  ) AS entry_at,
  to_char(
    exit_at AT TIME ZONE 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
  ) AS exit_at,
  mode,
  auto_closed
`;

function parseVisit(row: VisitRow): AttendanceVisitState {
  if (typeof row.auto_closed !== 'boolean') {
    throw new Error('ATTENDANCE_VISIT_INVALID_RECORD');
  }

  const visit: AttendanceVisitState = {
    id: VisitIdSchema.parse(row.id),
    entryAt: UtcTimestampSchema.parse(row.entry_at),
    exitAt: UtcTimestampSchema.nullable().parse(row.exit_at),
    mode: AttendanceModeSchema.parse(row.mode),
    autoClosed: row.auto_closed,
  };

  if (
    (visit.mode === 'entry_only' && (visit.exitAt !== null || visit.autoClosed)) ||
    (visit.autoClosed && visit.exitAt !== null)
  ) {
    throw new Error('ATTENDANCE_VISIT_INVALID_STATE');
  }

  return visit;
}

function databaseTimestamp(input: string): string {
  const timestamp = UtcTimestampSchema.parse(input);

  const fraction = timestamp.slice(19, -1).replace(/^\./, '').replace(/0+$/, '');

  if (fraction.length > 6) {
    throw new Error('ATTENDANCE_TIMESTAMP_PRECISION_UNSUPPORTED');
  }

  return timestamp;
}

export class PostgresAttendanceVisitRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  async findLatest(identifier: string): Promise<AttendanceVisitState | null> {
    const xieId = PersonIdentifierSchema.parse(identifier);

    const result = await this.database.query<VisitRow>(
      `
        SELECT ${VISIT_PROJECTION}
        FROM public.visits
        WHERE xie_id = $1
        ORDER BY
          GREATEST(entry_at, exit_at) DESC,
          id DESC
        LIMIT 1
      `,
      [xieId],
    );

    const row = result.rows[0];

    return row === undefined ? null : parseVisit(row);
  }

  async findOpen(identifier: string): Promise<AttendanceVisitState | null> {
    const xieId = PersonIdentifierSchema.parse(identifier);

    const result = await this.database.query<VisitRow>(
      `
        SELECT ${VISIT_PROJECTION}
        FROM public.visits
        WHERE xie_id = $1
          AND mode = 'entry_exit'
          AND exit_at IS NULL
          AND auto_closed = FALSE
        FOR UPDATE
      `,
      [xieId],
    );

    if (result.rows.length > 1) {
      throw new Error('ATTENDANCE_MULTIPLE_OPEN_VISITS');
    }

    const row = result.rows[0];

    return row === undefined ? null : parseVisit(row);
  }

  async insertEntry(
    person: AttendancePerson,
    scannedAt: string,
    modeInput: LibrarySettings['scanMode'],
  ): Promise<AttendanceVisitState> {
    if (!person.isActive) {
      throw new Error('ATTENDANCE_PERSON_INACTIVE');
    }

    const mode = AttendanceModeSchema.parse(modeInput);
    const timestamp = databaseTimestamp(scannedAt);

    const result = await this.database.query<VisitRow>(
      `
        INSERT INTO public.visits (
          xie_id,
          entry_at,
          mode,
          source,
          person_type,
          department,
          year,
          division
        )
        VALUES (
          $1,
          $2::timestamptz,
          $3,
          'scan',
          $4,
          $5,
          $6,
          $7
        )
        RETURNING ${VISIT_PROJECTION}
      `,
      [
        person.xieId,
        timestamp,
        mode,
        person.personType,
        person.department,
        person.year,
        person.division,
      ],
    );

    const row = result.rows[0];

    if (result.rowCount !== 1 || row === undefined) {
      throw new Error('ATTENDANCE_ENTRY_INSERT_FAILED');
    }

    return parseVisit(row);
  }

  async recordExit(
    identifier: string,
    visitIdInput: string,
    scannedAt: string,
  ): Promise<AttendanceVisitState> {
    const xieId = PersonIdentifierSchema.parse(identifier);

    const visitId = VisitIdSchema.parse(visitIdInput);
    const timestamp = databaseTimestamp(scannedAt);

    const result = await this.database.query<VisitRow>(
      `
        UPDATE public.visits
        SET exit_at = $3::timestamptz
        WHERE id = $1::bigint
          AND xie_id = $2
          AND mode = 'entry_exit'
          AND exit_at IS NULL
          AND auto_closed = FALSE
          AND entry_at <= $3::timestamptz
        RETURNING ${VISIT_PROJECTION}
      `,
      [visitId, xieId, timestamp],
    );

    const row = result.rows[0];

    if (result.rowCount !== 1 || row === undefined) {
      throw new Error('ATTENDANCE_EXIT_UPDATE_FAILED');
    }

    return parseVisit(row);
  }

  async closeAutomatically(
    identifier: string,
    visitIdInput: string,
  ): Promise<AttendanceVisitState> {
    const xieId = PersonIdentifierSchema.parse(identifier);

    const visitId = VisitIdSchema.parse(visitIdInput);

    const result = await this.database.query<VisitRow>(
      `
        UPDATE public.visits
        SET auto_closed = TRUE
        WHERE id = $1::bigint
          AND xie_id = $2
          AND mode = 'entry_exit'
          AND exit_at IS NULL
          AND auto_closed = FALSE
        RETURNING ${VISIT_PROJECTION}
      `,
      [visitId, xieId],
    );

    const row = result.rows[0];

    if (result.rowCount !== 1 || row === undefined) {
      throw new Error('ATTENDANCE_AUTO_CLOSE_FAILED');
    }

    return parseVisit(row);
  }
}
