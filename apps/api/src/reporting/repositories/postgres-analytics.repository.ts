import { DURATION_BUCKETS, type AnalyticsQuery, type TopVisitorsQuery } from '@xie-library/shared';

import type { DatabaseQueryable } from '../../lib/database/query.js';

export type AnalyticsOperation =
  'summary' | 'daily' | 'department' | 'division' | 'hourly' | 'duration' | 'duration-distribution';

const FILTERED_VISITS = `
  WITH filtered AS (
    SELECT
      v.xie_id,
      v.person_type,
      v.department,
      v.year,
      v.division,
      v.mode,
      v.entry_at,
      v.exit_at,
      v.auto_closed,
      (v.entry_at AT TIME ZONE 'Asia/Kolkata')::date
        AS reporting_date,
      EXTRACT(
        HOUR FROM v.entry_at AT TIME ZONE 'Asia/Kolkata'
      )::integer AS reporting_hour,
      CASE
        WHEN v.mode = 'entry_exit'
          AND v.exit_at IS NOT NULL
          AND NOT v.auto_closed
        THEN EXTRACT(
          EPOCH FROM (v.exit_at - v.entry_at)
        ) / 60
        ELSE NULL
      END AS duration_minutes
    FROM public.visits v
    WHERE v.entry_at >= (
      $1::date::timestamp AT TIME ZONE 'Asia/Kolkata'
    )
    AND v.entry_at < (
      ($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'
    )
    AND ($3::text IS NULL OR v.person_type::text = $3)
    AND ($4::text IS NULL OR v.department = $4)
    AND ($5::integer IS NULL OR v.year = $5)
    AND ($6::text IS NULL OR v.division = $6)
    AND ($7::text IS NULL OR v.mode::text = $7)
  )
`;

function parameters(query: AnalyticsQuery): unknown[] {
  return [
    query.from,
    query.to,
    query.personType ?? null,
    query.department ?? null,
    query.year ?? null,
    query.division ?? null,
    query.mode ?? null,
  ];
}

function count(value: unknown): number {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value)) {
    throw new Error('ANALYTICS_INVALID_COUNT');
  }

  const result = Number(value);

  if (!Number.isSafeInteger(result)) {
    throw new Error('ANALYTICS_COUNT_OVERFLOW');
  }

  return result;
}

function duration(value: unknown): number | null {
  if (value === null) {
    return null;
  }

  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error('ANALYTICS_INVALID_DURATION');
  }

  return value;
}

const BREAKDOWN = `
  COUNT(*)::text AS total_visits,
  COUNT(DISTINCT xie_id)::text AS unique_visitors,
  COUNT(*) FILTER (
    WHERE person_type = 'student'
  )::text AS student_visits,
  COUNT(*) FILTER (
    WHERE person_type = 'faculty'
  )::text AS faculty_visits
`;

const DURATION_STATISTICS = `
  COUNT(*)::text AS total_visits,
  COUNT(*) FILTER (
    WHERE mode = 'entry_only'
  )::text AS entry_only_visits,
  COUNT(duration_minutes)::text AS completed_visits,
  COUNT(*) FILTER (
    WHERE mode = 'entry_exit'
      AND exit_at IS NULL
      AND NOT auto_closed
  )::text AS open_visits,
  COUNT(*) FILTER (
    WHERE mode = 'entry_exit' AND auto_closed
  )::text AS auto_closed_visits,
  AVG(duration_minutes)::double precision AS average_duration,
  MIN(duration_minutes)::double precision AS minimum_duration,
  MAX(duration_minutes)::double precision AS maximum_duration
`;

const HISTOGRAM = `
  COUNT(*) FILTER (
    WHERE duration_minutes < 15
  )::text AS bucket_0,
  COUNT(*) FILTER (
    WHERE duration_minutes >= 15
      AND duration_minutes < 30
  )::text AS bucket_1,
  COUNT(*) FILTER (
    WHERE duration_minutes >= 30
      AND duration_minutes < 60
  )::text AS bucket_2,
  COUNT(*) FILTER (
    WHERE duration_minutes >= 60
      AND duration_minutes < 120
  )::text AS bucket_3,
  COUNT(*) FILTER (
    WHERE duration_minutes >= 120
      AND duration_minutes < 240
  )::text AS bucket_4,
  COUNT(*) FILTER (
    WHERE duration_minutes >= 240
  )::text AS bucket_5
`;

type Row = Record<string, unknown>;

function breakdown(row: Row) {
  return {
    totalVisits: count(row.total_visits),
    uniqueVisitors: count(row.unique_visitors),
    studentVisits: count(row.student_visits),
    facultyVisits: count(row.faculty_visits),
  };
}

function durationStatistics(row: Row) {
  return {
    totalVisits: count(row.total_visits),
    entryOnlyVisits: count(row.entry_only_visits),
    completedVisits: count(row.completed_visits),
    openVisits: count(row.open_visits),
    autoClosedVisits: count(row.auto_closed_visits),
    averageDurationMinutes: duration(row.average_duration),
    minimumDurationMinutes: duration(row.minimum_duration),
    maximumDurationMinutes: duration(row.maximum_duration),
  };
}

function first(rows: Row[]): Row {
  if (rows.length !== 1 || rows[0] === undefined) {
    throw new Error('ANALYTICS_INVALID_AGGREGATE_RESULT');
  }

  return rows[0];
}

export interface AnalyticsRepository {
  read(operation: AnalyticsOperation, query: AnalyticsQuery): Promise<unknown>;

  topVisitors(query: TopVisitorsQuery): Promise<unknown>;
}

export class PostgresAnalyticsRepository implements AnalyticsRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  private async execute(query: AnalyticsQuery, statement: string) {
    const result = await this.database.query<Row>(
      `${FILTERED_VISITS}\n${statement}`,
      parameters(query),
    );

    return result.rows;
  }

  async read(operation: AnalyticsOperation, query: AnalyticsQuery) {
    switch (operation) {
      case 'summary': {
        const row = first(
          await this.execute(
            query,
            `
              SELECT
                ${BREAKDOWN},
                AVG(duration_minutes)::double precision
                  AS average_duration
              FROM filtered
            `,
          ),
        );

        return {
          ...breakdown(row),
          averageDurationMinutes: duration(row.average_duration),
        };
      }

      case 'daily': {
        const rows = await this.execute(
          query,
          `
            SELECT
              to_char(reporting_date, 'YYYY-MM-DD') AS date,
              ${BREAKDOWN}
            FROM filtered
            GROUP BY reporting_date
            ORDER BY reporting_date ASC
          `,
        );

        return {
          daily: rows.map((row) => ({
            date: row.date,
            ...breakdown(row),
          })),
        };
      }

      case 'department': {
        const rows = await this.execute(
          query,
          `
            SELECT department, ${BREAKDOWN}
            FROM filtered
            GROUP BY department
            ORDER BY department COLLATE "C"
          `,
        );

        return {
          departments: rows.map((row) => ({
            department: row.department,
            ...breakdown(row),
          })),
        };
      }

      case 'division': {
        const rows = await this.execute(
          query,
          `
            SELECT
              department,
              year,
              division,
              COUNT(*)::text AS total_visits,
              COUNT(DISTINCT xie_id)::text AS unique_visitors
            FROM filtered
            WHERE person_type = 'student'
              AND year IS NOT NULL
              AND division IS NOT NULL
            GROUP BY department, year, division
            ORDER BY
              department COLLATE "C",
              year,
              division COLLATE "C"
          `,
        );

        return {
          divisions: rows.map((row) => ({
            department: row.department,
            year: row.year,
            division: row.division,
            totalVisits: count(row.total_visits),
            uniqueVisitors: count(row.unique_visitors),
          })),
        };
      }

      case 'hourly': {
        const rows = await this.execute(
          query,
          `
            SELECT reporting_hour, ${BREAKDOWN}
            FROM filtered
            GROUP BY reporting_hour
            ORDER BY reporting_hour
          `,
        );

        const byHour = new Map(rows.map((row) => [row.reporting_hour, breakdown(row)]));

        return {
          hours: Array.from({ length: 24 }, (_, hour) => ({
            hour,
            ...(byHour.get(hour) ?? {
              totalVisits: 0,
              uniqueVisitors: 0,
              studentVisits: 0,
              facultyVisits: 0,
            }),
          })),
        };
      }

      case 'duration': {
        return durationStatistics(
          first(await this.execute(query, `SELECT ${DURATION_STATISTICS} FROM filtered`)),
        );
      }

      case 'duration-distribution': {
        const row = first(
          await this.execute(
            query,
            `
              SELECT
                ${DURATION_STATISTICS},
                ${HISTOGRAM}
              FROM filtered
            `,
          ),
        );

        return {
          ...durationStatistics(row),
          distribution: DURATION_BUCKETS.map((bucket, index) => ({
            bucket,
            visitCount: count(row[`bucket_${index}`]),
          })),
        };
      }
    }
  }

  async topVisitors(query: TopVisitorsQuery) {
    const result = await this.database.query<Row>(
      `
        ${FILTERED_VISITS}
        SELECT
          f.xie_id,
          p.full_name,
          COUNT(*)::text AS total_visits
        FROM filtered f
        JOIN public.people p ON p.xie_id = f.xie_id
        GROUP BY f.xie_id, p.full_name
        ORDER BY COUNT(*) DESC, f.xie_id COLLATE "C"
        LIMIT $8
      `,
      [...parameters(query), query.limit],
    );

    return {
      visitors: result.rows.map((row) => ({
        xieId: row.xie_id,
        fullName: row.full_name,
        totalVisits: count(row.total_visits),
      })),
    };
  }
}
