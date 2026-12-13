import { describe, expect, it } from 'vitest';

import {
  AnalyticsSummaryExchangeSchema,
  DailyAnalyticsExchangeSchema,
  DepartmentAnalyticsExchangeSchema,
  DivisionAnalyticsExchangeSchema,
  HourlyAnalyticsExchangeSchema,
  DurationAnalyticsExchangeSchema,
  DurationDistributionExchangeSchema,
  TopVisitorsExchangeSchema,
  AnalyticsSummaryResponseSchema,
  DURATION_BUCKETS,
} from '../../src/analytics/contracts.js';

import type { z } from 'zod';

const range = {
  from: '2026-12-01',
  to: '2026-12-12',
};

const mixedCounts = {
  totalVisits: 100,
  uniqueVisitors: 75,
  studentVisits: 80,
  facultyVisits: 20,
};

const studentCounts = {
  totalVisits: 80,
  uniqueVisitors: 60,
  studentVisits: 80,
  facultyVisits: 0,
};

const facultyCounts = {
  totalVisits: 20,
  uniqueVisitors: 15,
  studentVisits: 0,
  facultyVisits: 20,
};

const emptyCounts = {
  totalVisits: 0,
  uniqueVisitors: 0,
  studentVisits: 0,
  facultyVisits: 0,
};

const department = 'Computer Engineering';

const division = {
  department,
  year: 2,
  division: 'A',
  totalVisits: 80,
  uniqueVisitors: 60,
};

const mixedDuration = {
  totalVisits: 100,
  entryOnlyVisits: 40,
  completedVisits: 50,
  openVisits: 5,
  autoClosedVisits: 5,
  averageDurationMinutes: 60,
  minimumDurationMinutes: 10,
  maximumDurationMinutes: 120,
};

const emptyDuration = {
  totalVisits: 0,
  entryOnlyVisits: 0,
  completedVisits: 0,
  openVisits: 0,
  autoClosedVisits: 0,
  averageDurationMinutes: null,
  minimumDurationMinutes: null,
  maximumDurationMinutes: null,
};

const entryOnlyDuration = {
  ...emptyDuration,
  totalVisits: 40,
  entryOnlyVisits: 40,
};

const entryExitDuration = {
  ...mixedDuration,
  totalVisits: 60,
  entryOnlyVisits: 0,
};

const distribution = DURATION_BUCKETS.map((bucket, index) => ({
  bucket,
  visitCount: [5, 5, 10, 25, 5, 0][index]!,
}));

const emptyDistribution = DURATION_BUCKETS.map((bucket) => ({
  bucket,
  visitCount: 0,
}));

function exchange(response: unknown, filters: Record<string, unknown> = {}) {
  return {
    query: { ...range, ...filters },
    response,
  };
}

function expectIssue(
  schema: z.ZodType,
  input: unknown,
  path: (string | number)[],
  message: string,
): void {
  const result = schema.safeParse(input);

  expect(result.success).toBe(false);

  if (!result.success) {
    expect(result.error.issues).toContainEqual(
      expect.objectContaining({
        code: 'custom',
        path,
        message,
      }),
    );
  }
}

function summary(counts = mixedCounts, averageDurationMinutes: number | null = null) {
  return { ...counts, averageDurationMinutes };
}

function hours(counts = mixedCounts) {
  return {
    hours: Array.from({ length: 24 }, (_, hour) => ({
      ...(hour === 10 ? counts : emptyCounts),
      hour,
    })),
  };
}

function visitors(count: number) {
  return {
    visitors: Array.from({ length: count }, (_, index) => ({
      xieId: `XIE${String(index + 1).padStart(4, '0')}`,
      fullName: `Synthetic Person ${index + 1}`,
      totalVisits: count - index,
    })),
  };
}

describe('Contextual person-type analytics', () => {
  const schemas = [
    {
      name: 'summary',
      schema: AnalyticsSummaryExchangeSchema,
      response: (counts: typeof mixedCounts) => summary(counts),
      path: ['response'],
    },
    {
      name: 'daily',
      schema: DailyAnalyticsExchangeSchema,
      response: (counts: typeof mixedCounts) => ({
        daily: [{ ...counts, date: range.from }],
      }),
      path: ['response', 'daily', 0],
    },
    {
      name: 'department',
      schema: DepartmentAnalyticsExchangeSchema,
      response: (counts: typeof mixedCounts) => ({
        departments: [{ ...counts, department }],
      }),
      path: ['response', 'departments', 0],
    },
    {
      name: 'hourly',
      schema: HourlyAnalyticsExchangeSchema,
      response: (counts: typeof mixedCounts) => hours(counts),
      path: ['response', 'hours', 10],
    },
  ];

  describe.each(schemas)('$name person-type filters', ({ schema, response, path }) => {
    it.each([
      { filters: {}, counts: mixedCounts },
      { filters: { personType: 'student' }, counts: studentCounts },
      { filters: { personType: 'faculty' }, counts: facultyCounts },
      { filters: { year: 2 }, counts: studentCounts },
      { filters: { year: '2' }, counts: studentCounts },
      { filters: { division: 'A' }, counts: studentCounts },
      { filters: { personType: 'student' }, counts: emptyCounts },
      { filters: { personType: 'faculty' }, counts: emptyCounts },
      { filters: { year: 2, division: 'A' }, counts: emptyCounts },
    ])('accepts compatible counts: $filters', ({ filters, counts }) => {
      expect(schema.safeParse(exchange(response(counts), filters)).success).toBe(true);
    });

    it.each([
      { personType: 'student' },
      { year: 2 },
      { year: '2' },
      { division: 'A' },
      { year: 2, division: 'A' },
    ])('rejects excluded faculty counts: %j', (filters) => {
      expectIssue(
        schema,
        exchange(response(mixedCounts), filters),
        [...path, 'facultyVisits'],
        'Faculty visits are excluded by the requested filters',
      );
    });

    it('rejects excluded student counts', () => {
      expectIssue(
        schema,
        exchange(response(mixedCounts), { personType: 'faculty' }),
        [...path, 'studentVisits'],
        'Student visits are excluded by the requested filters',
      );
    });

    it('preserves invalid faculty-year query rejection', () => {
      expect(
        schema.safeParse(
          exchange(response(emptyCounts), {
            personType: 'faculty',
            year: 2,
          }),
        ).success,
      ).toBe(false);
    });

    it('preserves mathematical count validation', () => {
      expect(
        schema.safeParse(exchange(response({ ...mixedCounts, totalVisits: 101 }))).success,
      ).toBe(false);
    });
  });
});

describe('Contextual summary duration', () => {
  it.each([0, 0.5, 60, 1440])('rejects entry-only average duration %s', (average) => {
    expectIssue(
      AnalyticsSummaryExchangeSchema,
      exchange(summary(studentCounts, average), {
        mode: 'entry_only',
      }),
      ['response', 'averageDurationMinutes'],
      'Average duration must be null for entry-only analytics',
    );
  });

  it.each([
    { mode: 'entry_only', average: null },
    { mode: 'entry_exit', average: null },
    { mode: 'entry_exit', average: 0 },
    { mode: 'entry_exit', average: 60 },
    { mode: undefined, average: 60 },
  ])('accepts compatible duration: %j', ({ mode, average }) => {
    expect(
      AnalyticsSummaryExchangeSchema.safeParse(exchange(summary(studentCounts, average), { mode }))
        .success,
    ).toBe(true);
  });

  it('preserves standalone summary response behaviour', () => {
    expect(AnalyticsSummaryResponseSchema.safeParse(summary(studentCounts, 60)).success).toBe(true);
  });
});

describe('Contextual daily analytics', () => {
  const row = (date: string) => ({ ...mixedCounts, date });

  it.each(['2026-12-01', '2026-12-06', '2026-12-12'])(
    'accepts an inclusive reporting date %s',
    (date) => {
      expect(DailyAnalyticsExchangeSchema.safeParse(exchange({ daily: [row(date)] })).success).toBe(
        true,
      );
    },
  );

  it.each(['2026-11-30', '2026-12-13'])('rejects an out-of-range date %s', (date) => {
    expectIssue(
      DailyAnalyticsExchangeSchema,
      exchange({ daily: [row(date)] }),
      ['response', 'daily', 0, 'date'],
      'Analytics date falls outside the requested reporting range',
    );
  });

  it('accepts sparse chronological dates', () => {
    expect(
      DailyAnalyticsExchangeSchema.safeParse(exchange({ daily: [row(range.from), row(range.to)] }))
        .success,
    ).toBe(true);
  });

  it('accepts an empty daily response', () => {
    expect(DailyAnalyticsExchangeSchema.safeParse(exchange({ daily: [] })).success).toBe(true);
  });

  it('rejects out-of-range zero-count rows', () => {
    expect(
      DailyAnalyticsExchangeSchema.safeParse(
        exchange({
          daily: [{ ...emptyCounts, date: '2026-12-13' }],
        }),
      ).success,
    ).toBe(false);
  });

  it('preserves duplicate date rejection', () => {
    expect(
      DailyAnalyticsExchangeSchema.safeParse(
        exchange({ daily: [row(range.from), row(range.from)] }),
      ).success,
    ).toBe(false);
  });

  it('preserves chronological ordering', () => {
    expect(
      DailyAnalyticsExchangeSchema.safeParse(exchange({ daily: [row(range.to), row(range.from)] }))
        .success,
    ).toBe(false);
  });

  it('reports date and person-type contradictions together', () => {
    const result = DailyAnalyticsExchangeSchema.safeParse(
      exchange({ daily: [row('2026-12-13')] }, { personType: 'student' }),
    );

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path)).toEqual(
        expect.arrayContaining([
          ['response', 'daily', 0, 'date'],
          ['response', 'daily', 0, 'facultyVisits'],
        ]),
      );
    }
  });
});

describe('Contextual department analytics', () => {
  const row = { ...mixedCounts, department };

  it('accepts a matching department', () => {
    expect(
      DepartmentAnalyticsExchangeSchema.safeParse(exchange({ departments: [row] }, { department }))
        .success,
    ).toBe(true);
  });

  it('normalizes department whitespace', () => {
    const parsed = DepartmentAnalyticsExchangeSchema.parse(
      exchange(
        { departments: [{ ...row, department: ` ${department} ` }] },
        { department: ` ${department} ` },
      ),
    );

    expect(parsed.query.department).toBe(department);
    expect(parsed.response.departments[0]?.department).toBe(department);
  });

  it.each(['Mechanical Engineering', 'computer engineering'])(
    'rejects a mismatching department: %s',
    (requested) => {
      expectIssue(
        DepartmentAnalyticsExchangeSchema,
        exchange({ departments: [row] }, { department: requested }),
        ['response', 'departments', 0, 'department'],
        'Department does not match the requested filter',
      );
    },
  );

  it('accepts multiple departments without a department filter', () => {
    expect(
      DepartmentAnalyticsExchangeSchema.safeParse(
        exchange({
          departments: [row, { ...row, department: 'Mechanical Engineering' }],
        }),
      ).success,
    ).toBe(true);
  });

  it('accepts an empty filtered response', () => {
    expect(
      DepartmentAnalyticsExchangeSchema.safeParse(exchange({ departments: [] }, { department }))
        .success,
    ).toBe(true);
  });

  it('rejects mismatching zero-count department rows', () => {
    expect(
      DepartmentAnalyticsExchangeSchema.safeParse(
        exchange(
          { departments: [{ ...emptyCounts, department }] },
          { department: 'Mechanical Engineering' },
        ),
      ).success,
    ).toBe(false);
  });

  it('preserves department uniqueness', () => {
    expect(
      DepartmentAnalyticsExchangeSchema.safeParse(exchange({ departments: [row, row] })).success,
    ).toBe(false);
  });
});

describe('Contextual division analytics', () => {
  it.each([
    {},
    { department },
    { year: 2 },
    { year: '2' },
    { division: 'A' },
    { personType: 'student' },
    { department, year: 2, division: 'A', personType: 'student' },
  ])('accepts matching division filters: %j', (filters) => {
    expect(
      DivisionAnalyticsExchangeSchema.safeParse(exchange({ divisions: [division] }, filters))
        .success,
    ).toBe(true);
  });

  it.each([
    {
      field: 'department',
      value: 'Mechanical Engineering',
      message: 'Department does not match the requested filter',
    },
    {
      field: 'year',
      value: 3,
      message: 'Academic year does not match the requested filter',
    },
    {
      field: 'year',
      value: '3',
      message: 'Academic year does not match the requested filter',
    },
    {
      field: 'division',
      value: 'B',
      message: 'Division does not match the requested filter',
    },
    {
      field: 'division',
      value: 'a',
      message: 'Division does not match the requested filter',
    },
  ])('rejects mismatching $field: $value', ({ field, value, message }) => {
    expectIssue(
      DivisionAnalyticsExchangeSchema,
      exchange({ divisions: [division] }, { [field]: value }),
      ['response', 'divisions', 0, field],
      message,
    );
  });

  it('rejects positive division counts for faculty reports', () => {
    expectIssue(
      DivisionAnalyticsExchangeSchema,
      exchange({ divisions: [division] }, { personType: 'faculty' }),
      ['response', 'divisions', 0, 'totalVisits'],
      'Faculty visits cannot contribute to student division analytics',
    );
  });

  it('accepts zero-count division rows for faculty reports', () => {
    expect(
      DivisionAnalyticsExchangeSchema.safeParse(
        exchange(
          {
            divisions: [{ ...division, totalVisits: 0, uniqueVisitors: 0 }],
          },
          { personType: 'faculty' },
        ),
      ).success,
    ).toBe(true);
  });

  it('accepts an empty faculty division response', () => {
    expect(
      DivisionAnalyticsExchangeSchema.safeParse(
        exchange({ divisions: [] }, { personType: 'faculty' }),
      ).success,
    ).toBe(true);
  });

  it('preserves duplicate division rejection', () => {
    expect(
      DivisionAnalyticsExchangeSchema.safeParse(exchange({ divisions: [division, division] }))
        .success,
    ).toBe(false);
  });

  it('normalizes department, division and academic year', () => {
    const parsed = DivisionAnalyticsExchangeSchema.parse(
      exchange(
        {
          divisions: [{ ...division, department: ` ${department} `, division: ' A ' }],
        },
        { department: ` ${department} `, year: '2', division: ' A ' },
      ),
    );

    expect(parsed.query.year).toBe(2);
    expect(parsed.query.department).toBe(department);
    expect(parsed.query.division).toBe('A');
    expect(parsed.response.divisions[0]?.division).toBe('A');
  });
});

describe('Contextual hourly analytics', () => {
  it('preserves the required 24-hour structure', () => {
    expect(
      HourlyAnalyticsExchangeSchema.safeParse(exchange({ hours: hours().hours.slice(0, 23) }))
        .success,
    ).toBe(false);
  });

  it('preserves chronological hour ordering', () => {
    expect(
      HourlyAnalyticsExchangeSchema.safeParse(exchange({ hours: hours().hours.reverse() })).success,
    ).toBe(false);
  });

  it('accepts a complete empty hourly report', () => {
    expect(HourlyAnalyticsExchangeSchema.safeParse(exchange(hours(emptyCounts))).success).toBe(
      true,
    );
  });
});

describe('Contextual duration mode validation', () => {
  const schemas = [
    {
      name: 'duration',
      schema: DurationAnalyticsExchangeSchema,
      response: (value: typeof mixedDuration | typeof emptyDuration) => value,
    },
    {
      name: 'distribution',
      schema: DurationDistributionExchangeSchema,
      response: (value: typeof mixedDuration | typeof emptyDuration) => ({
        ...value,
        distribution: value.completedVisits === 0 ? emptyDistribution : distribution,
      }),
    },
  ];

  describe.each(schemas)('$name mode filters', ({ schema, response }) => {
    it.each([
      { mode: undefined, value: mixedDuration },
      { mode: 'entry_only', value: entryOnlyDuration },
      { mode: 'entry_exit', value: entryExitDuration },
      { mode: 'entry_only', value: emptyDuration },
      { mode: 'entry_exit', value: emptyDuration },
      { mode: undefined, value: emptyDuration },
    ])('accepts compatible classifications: $mode', ({ mode, value }) => {
      expect(schema.safeParse(exchange(response(value), { mode })).success).toBe(true);
    });

    it.each(['completedVisits', 'openVisits', 'autoClosedVisits'])(
      'rejects entry-only reports containing %s',
      (field) => {
        expectIssue(
          schema,
          exchange(response(mixedDuration), { mode: 'entry_only' }),
          ['response', field],
          'Visit classification is excluded by entry-only mode',
        );
      },
    );

    it('rejects entry-only visits in entry-exit reports', () => {
      expectIssue(
        schema,
        exchange(response(mixedDuration), { mode: 'entry_exit' }),
        ['response', 'entryOnlyVisits'],
        'Entry-only visits are excluded by entry-exit mode',
      );
    });

    it('preserves duration classification reconciliation', () => {
      expect(
        schema.safeParse(exchange(response({ ...mixedDuration, totalVisits: 101 }))).success,
      ).toBe(false);
    });

    it('preserves duration statistic ordering', () => {
      expect(
        schema.safeParse(
          exchange(
            response({
              ...mixedDuration,
              averageDurationMinutes: 130,
            }),
          ),
        ).success,
      ).toBe(false);
    });
  });
});

describe('Contextual duration distribution inheritance', () => {
  it('preserves bucket count reconciliation', () => {
    expect(
      DurationDistributionExchangeSchema.safeParse(
        exchange({
          ...mixedDuration,
          distribution: emptyDistribution,
        }),
      ).success,
    ).toBe(false);
  });

  it('preserves canonical bucket ordering', () => {
    expect(
      DurationDistributionExchangeSchema.safeParse(
        exchange({
          ...mixedDuration,
          distribution: [...distribution].reverse(),
        }),
      ).success,
    ).toBe(false);
  });

  it('preserves minimum bucket consistency', () => {
    expect(
      DurationDistributionExchangeSchema.safeParse(
        exchange({
          ...mixedDuration,
          minimumDurationMinutes: 20,
          distribution,
        }),
      ).success,
    ).toBe(false);
  });

  it('safely rejects negative duration statistics', () => {
    const input = exchange({
      ...mixedDuration,
      minimumDurationMinutes: -1,
      distribution,
    });

    expect(() => DurationDistributionExchangeSchema.safeParse(input)).not.toThrow();

    expect(DurationDistributionExchangeSchema.safeParse(input).success).toBe(false);
  });
});

describe('Contextual top-visitors limits', () => {
  it.each([
    { limit: 1, count: 1 },
    { limit: 10, count: 10 },
    { limit: 100, count: 100 },
    { limit: 10, count: 5 },
    { limit: 10, count: 0 },
    { limit: '10', count: 10 },
    { limit: undefined, count: 10 },
  ])('accepts limit $limit and count $count', ({ limit, count }) => {
    expect(TopVisitorsExchangeSchema.safeParse(exchange(visitors(count), { limit })).success).toBe(
      true,
    );
  });

  it.each([
    { limit: 1, count: 2 },
    { limit: 10, count: 11 },
    { limit: '10', count: 11 },
    { limit: 99, count: 100 },
    { limit: undefined, count: 11 },
  ])('rejects limit $limit and count $count', ({ limit, count }) => {
    expectIssue(
      TopVisitorsExchangeSchema,
      exchange(visitors(count), { limit }),
      ['response', 'visitors'],
      'Response record count must not exceed the requested limit',
    );
  });

  it('normalizes string limits', () => {
    expect(TopVisitorsExchangeSchema.parse(exchange(visitors(5), { limit: '5' })).query.limit).toBe(
      5,
    );
  });

  it('preserves visitor uniqueness', () => {
    const visitor = visitors(1).visitors[0]!;

    expect(
      TopVisitorsExchangeSchema.safeParse(exchange({ visitors: [visitor, visitor] })).success,
    ).toBe(false);
  });

  it('preserves descending visit-count ordering', () => {
    expect(
      TopVisitorsExchangeSchema.safeParse(exchange({ visitors: visitors(3).visitors.reverse() }))
        .success,
    ).toBe(false);
  });

  it('does not invent unavailable visitor attributes', () => {
    expect(
      TopVisitorsExchangeSchema.safeParse(
        exchange(visitors(1), {
          personType: 'student',
          department,
          year: 2,
          division: 'A',
          mode: 'entry_only',
        }),
      ).success,
    ).toBe(true);
  });
});

describe('Analytics exchange envelope safety', () => {
  const cases = [
    {
      name: 'summary',
      schema: AnalyticsSummaryExchangeSchema,
      response: summary(studentCounts),
    },
    {
      name: 'daily',
      schema: DailyAnalyticsExchangeSchema,
      response: { daily: [] },
    },
    {
      name: 'department',
      schema: DepartmentAnalyticsExchangeSchema,
      response: { departments: [] },
    },
    {
      name: 'division',
      schema: DivisionAnalyticsExchangeSchema,
      response: { divisions: [] },
    },
    {
      name: 'hourly',
      schema: HourlyAnalyticsExchangeSchema,
      response: hours(emptyCounts),
    },
    {
      name: 'duration',
      schema: DurationAnalyticsExchangeSchema,
      response: emptyDuration,
    },
    {
      name: 'distribution',
      schema: DurationDistributionExchangeSchema,
      response: {
        ...emptyDuration,
        distribution: emptyDistribution,
      },
    },
    {
      name: 'top visitors',
      schema: TopVisitorsExchangeSchema,
      response: visitors(0),
    },
  ];

  describe.each(cases)('$name exchange safety', ({ schema, response }) => {
    it('accepts a valid exchange', () => {
      expect(schema.safeParse(exchange(response)).success).toBe(true);
    });

    it.each([
      { value: null },
      { value: undefined },
      { value: 123 },
      { value: '' },
      { value: [] },
      { value: {} },
    ])('safely rejects malformed envelope $value', ({ value }) => {
      expect(() => schema.safeParse(value)).not.toThrow();
      expect(schema.safeParse(value).success).toBe(false);
    });

    it('rejects unknown envelope properties', () => {
      expect(
        schema.safeParse({
          ...exchange(response),
          unexpected: true,
        }).success,
      ).toBe(false);
    });

    it('rejects unknown query properties', () => {
      expect(schema.safeParse(exchange(response, { unexpected: true })).success).toBe(false);
    });

    it('rejects unknown response properties', () => {
      expect(schema.safeParse(exchange({ ...response, unexpected: true })).success).toBe(false);
    });

    it('rejects reversed reporting dates', () => {
      expect(schema.safeParse(exchange(response, { from: range.to, to: range.from })).success).toBe(
        false,
      );
    });

    it('rejects reporting ranges exceeding 366 days', () => {
      expect(
        schema.safeParse(
          exchange(response, {
            from: '2026-01-01',
            to: '2027-01-02',
          }),
        ).success,
      ).toBe(false);
    });

    it('safely rejects malformed response values', () => {
      const input = exchange(null);

      expect(() => schema.safeParse(input)).not.toThrow();
      expect(schema.safeParse(input).success).toBe(false);
    });

    it('does not mutate input data', () => {
      const input = exchange(response, { year: '2' });
      const original = structuredClone(input);

      const parsed = schema.safeParse(input);

      expect(parsed.success).toBe(true);

      if (parsed.success) {
        expect(parsed.data.query.year).toBe(2);
      }

      expect(input.query.year).toBe('2');
      expect(input).toEqual(original);
    });

    it('accepts valid input after malformed input', () => {
      expect(schema.safeParse(null).success).toBe(false);
      expect(schema.safeParse(exchange(response)).success).toBe(true);
    });
  });
});
