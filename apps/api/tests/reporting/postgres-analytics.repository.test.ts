import { describe, expect, it, vi } from 'vitest';

import {
  AnalyticsQuerySchema,
  TopVisitorsQuerySchema,
  DURATION_BUCKETS,
} from '@xie-library/shared';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

import { PostgresAnalyticsRepository } from '../../src/reporting/repositories/postgres-analytics.repository.js';

import { AnalyticsService } from '../../src/reporting/services/analytics.service.js';

const query = AnalyticsQuerySchema.parse({
  from: '2026-12-01',
  to: '2026-12-13',
});

const breakdown = {
  total_visits: '3',
  unique_visitors: '2',
  student_visits: '2',
  faculty_visits: '1',
};

const durationRow = {
  total_visits: '4',
  entry_only_visits: '1',
  completed_visits: '1',
  open_visits: '1',
  auto_closed_visits: '1',
  average_duration: 15.5,
  minimum_duration: 15.5,
  maximum_duration: 15.5,
};

function setup(rows: Record<string, unknown>[]) {
  const execute = vi.fn().mockResolvedValue({
    rows,
    rowCount: rows.length,
  });

  const database = {
    query: execute,
  } as unknown as DatabaseQueryable;

  const repository = new PostgresAnalyticsRepository(database);

  return {
    execute,
    repository,
    service: new AnalyticsService(repository),
  };
}

describe('PostgresAnalyticsRepository', () => {
  it('maps summary counts and fractional durations', async () => {
    const { repository } = setup([
      {
        ...breakdown,
        average_duration: 12.75,
      },
    ]);

    await expect(repository.read('summary', query)).resolves.toEqual({
      totalVisits: 3,
      uniqueVisitors: 2,
      studentVisits: 2,
      facultyVisits: 1,
      averageDurationMinutes: 12.75,
    });
  });

  it('passes all historical filters as SQL parameters', async () => {
    const { repository, execute } = setup([
      {
        ...breakdown,
        average_duration: null,
      },
    ]);

    const filters = AnalyticsQuerySchema.parse({
      ...query,
      personType: 'student',
      department: "Computer Science ' Test",
      year: 2,
      division: 'A',
      mode: 'entry_exit',
    });

    await repository.read('summary', filters);

    const [sql, values] = execute.mock.calls[0] ?? [];

    expect(values).toEqual([
      query.from,
      query.to,
      'student',
      "Computer Science ' Test",
      2,
      'A',
      'entry_exit',
    ]);

    expect(sql).not.toContain("Computer Science ' Test");

    expect(sql).toContain('v.department');
    expect(sql).toContain('v.person_type');
    expect(sql).toContain('v.year');
    expect(sql).toContain('v.division');
  });

  it('uses IST half-open reporting boundaries', async () => {
    const { repository, execute } = setup([]);

    await repository.read('daily', query);

    const [sql] = execute.mock.calls[0] ?? [];

    expect(sql).toContain('Asia/Kolkata');
    expect(sql).toContain('v.entry_at >=');
    expect(sql).toContain('v.entry_at <');
    expect(sql).toContain('$2::date + 1');
  });

  it('maps daily analytics', async () => {
    const { repository } = setup([
      {
        date: '2026-12-01',
        ...breakdown,
      },
    ]);

    await expect(repository.read('daily', query)).resolves.toEqual({
      daily: [
        {
          date: '2026-12-01',
          totalVisits: 3,
          uniqueVisitors: 2,
          studentVisits: 2,
          facultyVisits: 1,
        },
      ],
    });
  });

  it('maps departmental analytics', async () => {
    const { repository } = setup([
      {
        department: 'Computer Science',
        ...breakdown,
      },
    ]);

    await expect(repository.read('department', query)).resolves.toEqual({
      departments: [
        {
          department: 'Computer Science',
          totalVisits: 3,
          uniqueVisitors: 2,
          studentVisits: 2,
          facultyVisits: 1,
        },
      ],
    });
  });

  it('maps academic division analytics', async () => {
    const { repository, execute } = setup([
      {
        department: 'Computer Science',
        year: 2,
        division: 'A',
        total_visits: '3',
        unique_visitors: '2',
      },
    ]);

    await expect(repository.read('division', query)).resolves.toEqual({
      divisions: [
        {
          department: 'Computer Science',
          year: 2,
          division: 'A',
          totalVisits: 3,
          uniqueVisitors: 2,
        },
      ],
    });

    const [sql] = execute.mock.calls[0] ?? [];

    expect(sql).toContain("WHERE person_type = 'student'");
  });

  it('fills missing hourly buckets with zero counts', async () => {
    const { repository } = setup([
      {
        reporting_hour: 10,
        ...breakdown,
      },
    ]);

    const result = await repository.read('hourly', query);

    expect(result).toMatchObject({
      hours: expect.any(Array),
    });

    if (!('hours' in result)) {
      throw new Error('EXPECTED_HOURLY_RESULT');
    }

    expect(result.hours).toHaveLength(24);

    expect(result.hours[0]).toEqual({
      hour: 0,
      totalVisits: 0,
      uniqueVisitors: 0,
      studentVisits: 0,
      facultyVisits: 0,
    });

    expect(result.hours[10]).toEqual({
      hour: 10,
      totalVisits: 3,
      uniqueVisitors: 2,
      studentVisits: 2,
      facultyVisits: 1,
    });
  });

  it('maps all duration classifications', async () => {
    const { service } = setup([durationRow]);

    await expect(service.duration(query)).resolves.toEqual({
      totalVisits: 4,
      entryOnlyVisits: 1,
      completedVisits: 1,
      openVisits: 1,
      autoClosedVisits: 1,
      averageDurationMinutes: 15.5,
      minimumDurationMinutes: 15.5,
      maximumDurationMinutes: 15.5,
    });
  });

  it('maps duration distribution buckets', async () => {
    const { service } = setup([
      {
        ...durationRow,
        bucket_0: '0',
        bucket_1: '1',
        bucket_2: '0',
        bucket_3: '0',
        bucket_4: '0',
        bucket_5: '0',
      },
    ]);

    const response = await service.durationDistribution(query);

    expect(response.distribution).toEqual(
      DURATION_BUCKETS.map((bucket, index) => ({
        bucket,
        visitCount: index === 1 ? 1 : 0,
      })),
    );
  });

  it('parameterizes top visitor limits', async () => {
    const { repository, execute } = setup([]);

    await repository.topVisitors(
      TopVisitorsQuerySchema.parse({
        ...query,
        limit: 5,
      }),
    );

    const [sql, values] = execute.mock.calls[0] ?? [];

    expect(values).toEqual([query.from, query.to, null, null, null, null, null, 5]);

    expect(sql).toContain('LIMIT $8');
    expect(sql).toContain('ORDER BY COUNT(*) DESC');
  });

  it('maps top visitor identities and counts', async () => {
    const { repository } = setup([
      {
        xie_id: '000123',
        full_name: 'Synthetic Visitor',
        total_visits: '5',
      },
    ]);

    await expect(repository.topVisitors(TopVisitorsQuerySchema.parse(query))).resolves.toEqual({
      visitors: [
        {
          xieId: '000123',
          fullName: 'Synthetic Visitor',
          totalVisits: 5,
        },
      ],
    });
  });

  it.each(['-1', '1.5', '01', '9007199254740992', 3, null])(
    'rejects invalid database counts',
    async (value) => {
      const { repository } = setup([
        {
          ...breakdown,
          total_visits: value,
          average_duration: null,
        },
      ]);

      await expect(repository.read('summary', query)).rejects.toThrow();
    },
  );

  it.each([-1, Infinity, NaN, '12.5'])('rejects invalid database durations', async (value) => {
    const { repository } = setup([
      {
        ...breakdown,
        average_duration: value,
      },
    ]);

    await expect(repository.read('summary', query)).rejects.toThrow();
  });

  it('rejects missing aggregate rows', async () => {
    const { repository } = setup([]);

    await expect(repository.read('summary', query)).rejects.toThrow(
      'ANALYTICS_INVALID_AGGREGATE_RESULT',
    );
  });

  it('propagates database failures', async () => {
    const { repository, execute } = setup([]);

    execute.mockRejectedValueOnce(new Error('DATABASE_FAILURE'));

    await expect(repository.read('daily', query)).rejects.toThrow('DATABASE_FAILURE');
  });
});
