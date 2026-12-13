import {
  VisitRecordSchema,
  UtcTimestampSchema,
  VisitIdSchema,
  type VisitRecord,
  type VisitsQuery,
} from '@xie-library/shared';

import type { DatabaseQueryable } from '../../lib/database/query.js';

export interface VisitHistoryPosition {
  readonly entryAt: string;
  readonly id: string;
}

export interface VisitHistoryRepository {
  list(
    filters: VisitsQuery,
    xieId: string | null,
    after: VisitHistoryPosition | null,
    limit: number,
  ): Promise<VisitRecord[]>;
}

interface VisitRow {
  id: string;
  xie_id: string;
  full_name: string;
  department: string;
  entry_at: string;
  exit_at: string | null;
  source: string;
  mode: string;
  auto_closed: boolean;
  person_type: string;
  year: number | null;
  division: string | null;
}

function mapVisit(row: VisitRow): VisitRecord {
  return VisitRecordSchema.parse({
    id: row.id,
    xieId: row.xie_id,
    fullName: row.full_name,
    department: row.department,
    entryAt: row.entry_at,
    exitAt: row.exit_at,
    source: row.source,
    mode: row.mode,
    autoClosed: row.auto_closed,
    personType: row.person_type,
    year: row.year,
    division: row.division,
  });
}

export class PostgresVisitHistoryRepository implements VisitHistoryRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  async list(
    filters: VisitsQuery,
    xieId: string | null,
    after: VisitHistoryPosition | null,
    limit: number,
  ): Promise<VisitRecord[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 101) {
      throw new Error('Invalid visit history limit');
    }

    if (after !== null) {
      UtcTimestampSchema.parse(after.entryAt);
      VisitIdSchema.parse(after.id);
    }

    const result = await this.database.query<VisitRow>(
      `
        SELECT
          v.id::text AS id,
          v.xie_id,
          p.full_name,
          v.department,
          to_char(
            v.entry_at AT TIME ZONE 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
          ) AS entry_at,
          to_char(
            v.exit_at AT TIME ZONE 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
          ) AS exit_at,
          v.source,
          v.mode,
          v.auto_closed,
          v.person_type,
          v.year,
          v.division
        FROM public.visits AS v
        INNER JOIN public.people AS p
          ON p.xie_id = v.xie_id
        WHERE
          v.entry_at >= (
            $1::date::timestamp
            AT TIME ZONE 'Asia/Kolkata'
          )
          AND v.entry_at < (
            ($2::date + 1)::timestamp
            AT TIME ZONE 'Asia/Kolkata'
          )
          AND ($3::text IS NULL OR v.person_type = $3)
          AND ($4::text IS NULL OR v.department = $4)
          AND ($5::integer IS NULL OR v.year = $5)
          AND ($6::text IS NULL OR v.division = $6)
          AND ($7::text IS NULL OR v.mode = $7)
          AND ($8::text IS NULL OR v.xie_id = $8)
          AND (
            $9::timestamptz IS NULL
            OR (v.entry_at, v.id) <
               ($9::timestamptz, $10::bigint)
          )
        ORDER BY v.entry_at DESC, v.id DESC
        LIMIT $11
      `,
      [
        filters.from,
        filters.to,
        filters.personType ?? null,
        filters.department ?? null,
        filters.year ?? null,
        filters.division ?? null,
        filters.mode ?? null,
        xieId,
        after?.entryAt ?? null,
        after?.id ?? null,
        limit,
      ],
    );

    return result.rows.map(mapVisit);
  }
}
