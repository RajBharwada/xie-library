import { describe, expect, it } from 'vitest';

import {
  AnalyticsQuerySchema,
  AnalyticsSummaryResponseSchema,
  DailyAnalyticsResponseSchema,
  DepartmentAnalyticsResponseSchema,
  DivisionAnalyticsResponseSchema,
  HourlyAnalyticsResponseSchema,
  DurationAnalyticsResponseSchema,
  TopVisitorsQuerySchema,
  TopVisitorsResponseSchema,
} from '../../src/analytics/contracts.js';

const counts = {
  totalVisits: 100,
  uniqueVisitors: 75,
  studentVisits: 80,
  facultyVisits: 20,
};

const emptyCounts = {
  totalVisits: 0,
  uniqueVisitors: 0,
  studentVisits: 0,
  facultyVisits: 0,
};

const range = {
  from: '2026-12-01',
  to: '2026-12-12',
};

describe('Analytics query contracts', () => {
  it('accepts the common reporting filters', () => {
    expect(AnalyticsQuerySchema.parse(range)).toEqual(range);
  });

  it('rejects reversed date ranges', () => {
    expect(
      AnalyticsQuerySchema.safeParse({
        from: range.to,
        to: range.from,
      }).success,
    ).toBe(false);
  });

  it('rejects faculty academic-year filters', () => {
    expect(
      AnalyticsQuerySchema.safeParse({
        ...range,
        personType: 'faculty',
        year: 2,
      }).success,
    ).toBe(false);
  });

  it('rejects unknown query parameters', () => {
    expect(
      AnalyticsQuerySchema.safeParse({
        ...range,
        role: 'admin',
      }).success,
    ).toBe(false);
  });
});

describe('Analytics summary', () => {
  it.each([null, 0, 72.5])('accepts average duration %s', (averageDurationMinutes) => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        ...counts,
        averageDurationMinutes,
      }).success,
    ).toBe(true);
  });

  it('accepts an empty summary', () => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        ...emptyCounts,
        averageDurationMinutes: null,
      }).success,
    ).toBe(true);
  });

  it('preserves count breakdown validation', () => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        ...counts,
        totalVisits: 101,
        averageDurationMinutes: null,
      }).success,
    ).toBe(false);
  });

  it('rejects negative average duration', () => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        ...counts,
        averageDurationMinutes: -1,
      }).success,
    ).toBe(false);
  });
});

describe('Daily analytics', () => {
  const first = {
    ...counts,
    date: '2026-12-01',
  };

  const second = {
    ...emptyCounts,
    date: '2026-12-02',
  };

  it('accepts chronological daily rows', () => {
    expect(
      DailyAnalyticsResponseSchema.safeParse({
        daily: [first, second],
      }).success,
    ).toBe(true);
  });

  it('accepts an empty daily response', () => {
    expect(
      DailyAnalyticsResponseSchema.safeParse({
        daily: [],
      }).success,
    ).toBe(true);
  });

  it('rejects duplicate dates', () => {
    expect(
      DailyAnalyticsResponseSchema.safeParse({
        daily: [first, first],
      }).success,
    ).toBe(false);
  });

  it('rejects unordered dates', () => {
    expect(
      DailyAnalyticsResponseSchema.safeParse({
        daily: [second, first],
      }).success,
    ).toBe(false);
  });

  it('rejects invalid calendar dates', () => {
    expect(
      DailyAnalyticsResponseSchema.safeParse({
        daily: [
          {
            ...first,
            date: '2026-02-30',
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('Department analytics', () => {
  it('accepts department statistics', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [
          {
            ...counts,
            department: 'Computer Engineering',
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('rejects invalid department names', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [
          {
            ...counts,
            department: '',
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('accepts an empty department response', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [],
      }).success,
    ).toBe(true);
  });
});

describe('Division analytics', () => {
  const division = {
    department: 'Computer Engineering',
    year: 2,
    division: 'A',
    totalVisits: 100,
    uniqueVisitors: 40,
  };

  it('accepts a division breakdown', () => {
    expect(
      DivisionAnalyticsResponseSchema.safeParse({
        divisions: [division],
      }).success,
    ).toBe(true);
  });

  it.each([
    { year: null },
    { year: 5 },
    { division: null },
    { division: '' },
    { uniqueVisitors: 101 },
    { uniqueVisitors: 0 },
    { totalVisits: -1 },
  ])('rejects invalid division %j', (overrides) => {
    expect(
      DivisionAnalyticsResponseSchema.safeParse({
        divisions: [
          {
            ...division,
            ...overrides,
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('Hourly analytics', () => {
  const hours = Array.from({ length: 24 }, (_, hour) => ({
    ...emptyCounts,
    hour,
  }));

  it('accepts exactly 24 ordered hourly rows', () => {
    expect(
      HourlyAnalyticsResponseSchema.safeParse({
        hours,
      }).success,
    ).toBe(true);
  });

  it('rejects missing hours', () => {
    expect(
      HourlyAnalyticsResponseSchema.safeParse({
        hours: hours.slice(0, 23),
      }).success,
    ).toBe(false);
  });

  it('rejects additional hours', () => {
    expect(
      HourlyAnalyticsResponseSchema.safeParse({
        hours: [...hours, hours[0]],
      }).success,
    ).toBe(false);
  });

  it('rejects reversed hourly ordering', () => {
    expect(
      HourlyAnalyticsResponseSchema.safeParse({
        hours: [...hours].reverse(),
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate hours', () => {
    expect(
      HourlyAnalyticsResponseSchema.safeParse({
        hours: hours.map((row) => ({
          ...row,
          hour: 0,
        })),
      }).success,
    ).toBe(false);
  });
});

describe('Duration analytics', () => {
  const duration = {
    totalVisits: 100,
    entryOnlyVisits: 40,
    completedVisits: 50,
    openVisits: 5,
    autoClosedVisits: 5,
    averageDurationMinutes: 60,
    minimumDurationMinutes: 10,
    maximumDurationMinutes: 120,
  };

  it('accepts consistent duration statistics', () => {
    expect(DurationAnalyticsResponseSchema.parse(duration)).toEqual(duration);
  });

  it('accepts an empty duration response', () => {
    expect(
      DurationAnalyticsResponseSchema.safeParse({
        totalVisits: 0,
        entryOnlyVisits: 0,
        completedVisits: 0,
        openVisits: 0,
        autoClosedVisits: 0,
        averageDurationMinutes: null,
        minimumDurationMinutes: null,
        maximumDurationMinutes: null,
      }).success,
    ).toBe(true);
  });

  it('accepts entry-only attendance without durations', () => {
    expect(
      DurationAnalyticsResponseSchema.safeParse({
        totalVisits: 100,
        entryOnlyVisits: 100,
        completedVisits: 0,
        openVisits: 0,
        autoClosedVisits: 0,
        averageDurationMinutes: null,
        minimumDurationMinutes: null,
        maximumDurationMinutes: null,
      }).success,
    ).toBe(true);
  });

  it.each([
    { totalVisits: 101 },
    { completedVisits: 51 },
    { averageDurationMinutes: null },
    { minimumDurationMinutes: null },
    { maximumDurationMinutes: null },
    { averageDurationMinutes: -1 },
    { minimumDurationMinutes: 61 },
    { maximumDurationMinutes: 59 },
    { autoClosedVisits: -1 },
  ])('rejects invalid duration %j', (overrides) => {
    expect(
      DurationAnalyticsResponseSchema.safeParse({
        ...duration,
        ...overrides,
      }).success,
    ).toBe(false);
  });

  it('rejects duration statistics without completed visits', () => {
    expect(
      DurationAnalyticsResponseSchema.safeParse({
        ...duration,
        completedVisits: 0,
        entryOnlyVisits: 90,
      }).success,
    ).toBe(false);
  });
});

describe('Top visitors query', () => {
  it('defaults to ten visitors', () => {
    expect(TopVisitorsQuerySchema.parse(range)).toEqual({
      ...range,
      limit: 10,
    });
  });

  it('accepts an explicit query-string limit', () => {
    expect(
      TopVisitorsQuerySchema.parse({
        ...range,
        limit: '25',
      }).limit,
    ).toBe(25);
  });

  it.each([0, 101, -1, 1.5, 'abc', '1e2', '', ' 10 '])('rejects invalid limit %s', (limit) => {
    expect(
      TopVisitorsQuerySchema.safeParse({
        ...range,
        limit,
      }).success,
    ).toBe(false);
  });
});

describe('Top visitors response', () => {
  const first = {
    xieId: 'XIE0001',
    fullName: 'Synthetic Student',
    totalVisits: 50,
  };

  const second = {
    xieId: 'XIE0002',
    fullName: 'Synthetic Visitor',
    totalVisits: 40,
  };

  it('accepts descending visit counts', () => {
    expect(
      TopVisitorsResponseSchema.safeParse({
        visitors: [first, second],
      }).success,
    ).toBe(true);
  });

  it('accepts equal visit counts', () => {
    expect(
      TopVisitorsResponseSchema.safeParse({
        visitors: [
          first,
          {
            ...second,
            totalVisits: 50,
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('accepts empty results', () => {
    expect(
      TopVisitorsResponseSchema.safeParse({
        visitors: [],
      }).success,
    ).toBe(true);
  });

  it('rejects ascending visit counts', () => {
    expect(
      TopVisitorsResponseSchema.safeParse({
        visitors: [second, first],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate visitors', () => {
    expect(
      TopVisitorsResponseSchema.safeParse({
        visitors: [first, first],
      }).success,
    ).toBe(false);
  });

  it('rejects zero visit counts', () => {
    expect(
      TopVisitorsResponseSchema.safeParse({
        visitors: [
          {
            ...first,
            totalVisits: 0,
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects sensitive fields', () => {
    expect(
      TopVisitorsResponseSchema.safeParse({
        visitors: [
          {
            ...first,
            email: 'private@example.com',
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects oversized results', () => {
    expect(
      TopVisitorsResponseSchema.safeParse({
        visitors: Array.from({ length: 101 }, (_, index) => ({
          ...first,
          xieId: `XIE${index}`,
        })),
      }).success,
    ).toBe(false);
  });
});

describe('Analytics aggregation field constraints', () => {
  const departmentRow = {
    ...counts,
    department: 'Computer Engineering',
  };

  const divisionRow = {
    department: 'Computer Engineering',
    year: 2,
    division: 'A',
    totalVisits: 100,
    uniqueVisitors: 40,
  };

  it('accepts a maximum-length department aggregation name', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [
          {
            ...departmentRow,
            department: 'A'.repeat(128),
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('rejects an oversized department aggregation name', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [
          {
            ...departmentRow,
            department: 'A'.repeat(129),
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('normalizes maximum-length department aggregation names', () => {
    const department = 'A'.repeat(128);

    const result = DepartmentAnalyticsResponseSchema.parse({
      departments: [
        {
          ...departmentRow,
          department: `  ${department}  `,
        },
      ],
    });

    expect(result.departments[0]?.department).toBe(department);
  });

  it('accepts maximum-length division aggregation fields', () => {
    expect(
      DivisionAnalyticsResponseSchema.safeParse({
        divisions: [
          {
            ...divisionRow,
            department: 'A'.repeat(128),
            division: 'B'.repeat(32),
          },
        ],
      }).success,
    ).toBe(true);
  });

  it.each([
    { department: 'A'.repeat(129) },
    { division: 'B'.repeat(33) },
    { division: 'B'.repeat(64) },
  ])('rejects oversized division aggregation fields %j', (overrides) => {
    expect(
      DivisionAnalyticsResponseSchema.safeParse({
        divisions: [{ ...divisionRow, ...overrides }],
      }).success,
    ).toBe(false);
  });

  it('normalizes maximum-length division aggregation fields', () => {
    const department = 'A'.repeat(128);
    const division = 'B'.repeat(32);

    const result = DivisionAnalyticsResponseSchema.parse({
      divisions: [
        {
          ...divisionRow,
          department: `  ${department}  `,
          division: `  ${division}  `,
        },
      ],
    });

    expect(result.divisions[0]?.department).toBe(department);
    expect(result.divisions[0]?.division).toBe(division);
  });
});

describe('Analytics reporting filter inheritance', () => {
  it.each([
    ['analytics', AnalyticsQuerySchema],
    ['top visitors', TopVisitorsQuerySchema],
  ] as const)('accepts maximum-length %s filters', (_name, schema) => {
    const department = 'A'.repeat(128);
    const division = 'B'.repeat(32);

    const result = schema.parse({
      ...range,
      department,
      division,
    });

    expect(result.department).toBe(department);
    expect(result.division).toBe(division);
  });

  it.each([
    { department: 'A'.repeat(129) },
    { division: 'B'.repeat(33) },
    { division: 'B'.repeat(64) },
    { personType: 'faculty', year: 2 },
    { personType: 'faculty', division: 'A' },
    { to: '2026-11-30' },
  ])('preserves common reporting validation %j', (overrides) => {
    expect(
      AnalyticsQuerySchema.safeParse({
        ...range,
        ...overrides,
      }).success,
    ).toBe(false);

    expect(
      TopVisitorsQuerySchema.safeParse({
        ...range,
        ...overrides,
      }).success,
    ).toBe(false);
  });
});

describe('Analytics reporting date-range limits', () => {
  const schemas = [
    ['AnalyticsQuerySchema', AnalyticsQuerySchema],
    ['TopVisitorsQuerySchema', TopVisitorsQuerySchema],
  ] as const;

  it.each(schemas)('%s accepts a 366-day range', (_name, schema) => {
    expect(
      schema.safeParse({
        from: '2028-01-01',
        to: '2028-12-31',
      }).success,
    ).toBe(true);
  });

  it.each(schemas)('%s rejects a 367-day range', (_name, schema) => {
    expect(
      schema.safeParse({
        from: '2028-01-01',
        to: '2029-01-01',
      }).success,
    ).toBe(false);
  });

  it.each(schemas)('%s accepts same-day reporting', (_name, schema) => {
    expect(
      schema.safeParse({
        from: '2026-12-12',
        to: '2026-12-12',
      }).success,
    ).toBe(true);
  });

  it.each(schemas)('%s rejects reversed ranges', (_name, schema) => {
    expect(
      schema.safeParse({
        from: '2026-12-31',
        to: '2026-01-01',
      }).success,
    ).toBe(false);
  });

  it.each(schemas)('%s preserves faculty restrictions', (_name, schema) => {
    expect(
      schema.safeParse({
        from: '2028-01-01',
        to: '2028-12-31',
        personType: 'faculty',
        division: 'A',
      }).success,
    ).toBe(false);
  });
});

describe('Department aggregation uniqueness', () => {
  const row = {
    ...counts,
    department: 'Computer Engineering',
  };

  it('accepts multiple distinct departments without requiring sorting', () => {
    const departments = [
      { ...row, department: 'Information Technology' },
      row,
      { ...row, department: 'Electronics Engineering' },
    ];

    expect(DepartmentAnalyticsResponseSchema.parse({ departments })).toEqual({ departments });
  });

  it('rejects identical department rows', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [row, row],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate departments with different statistics', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [row, { ...emptyCounts, department: row.department }],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate departments after whitespace normalization', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [row, { ...row, department: '  Computer Engineering  ' }],
      }).success,
    ).toBe(false);
  });

  it('rejects nonadjacent duplicate departments', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [row, { ...row, department: 'Information Technology' }, row],
      }).success,
    ).toBe(false);
  });

  it('preserves case-sensitive department identities', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [row, { ...row, department: 'computer engineering' }],
      }).success,
    ).toBe(true);
  });

  it('reports every repeated department at its corresponding index', () => {
    const result = DepartmentAnalyticsResponseSchema.safeParse({
      departments: [row, row, row],
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'custom',
            path: ['departments', 1, 'department'],
            message: 'Duplicate department',
          }),
          expect.objectContaining({
            code: 'custom',
            path: ['departments', 2, 'department'],
            message: 'Duplicate department',
          }),
        ]),
      );
    }
  });

  it('preserves count consistency for unique departments', () => {
    expect(
      DepartmentAnalyticsResponseSchema.safeParse({
        departments: [
          row,
          {
            ...row,
            department: 'Information Technology',
            totalVisits: 101,
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('Division aggregation uniqueness', () => {
  const row = {
    department: 'Computer Engineering',
    year: 2,
    division: 'A',
    totalVisits: 100,
    uniqueVisitors: 40,
  };

  it('accepts an empty division aggregation', () => {
    expect(
      DivisionAnalyticsResponseSchema.parse({
        divisions: [],
      }),
    ).toEqual({ divisions: [] });
  });

  it.each([{ department: 'Information Technology' }, { year: 1 }, { division: 'B' }])(
    'accepts distinct composite identities %j',
    (overrides) => {
      expect(
        DivisionAnalyticsResponseSchema.safeParse({
          divisions: [row, { ...row, ...overrides }],
        }).success,
      ).toBe(true);
    },
  );

  it('rejects identical division rows', () => {
    expect(
      DivisionAnalyticsResponseSchema.safeParse({
        divisions: [row, row],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate identities with different statistics', () => {
    expect(
      DivisionAnalyticsResponseSchema.safeParse({
        divisions: [
          row,
          {
            ...row,
            totalVisits: 50,
            uniqueVisitors: 20,
          },
        ],
      }).success,
    ).toBe(false);
  });

  it.each([
    { department: '  Computer Engineering  ' },
    { division: '  A  ' },
    {
      department: '  Computer Engineering  ',
      division: '  A  ',
    },
  ])('rejects duplicates after normalization %j', (overrides) => {
    expect(
      DivisionAnalyticsResponseSchema.safeParse({
        divisions: [row, { ...row, ...overrides }],
      }).success,
    ).toBe(false);
  });

  it('rejects nonadjacent duplicate composite identities', () => {
    expect(
      DivisionAnalyticsResponseSchema.safeParse({
        divisions: [row, { ...row, division: 'B' }, row],
      }).success,
    ).toBe(false);
  });

  it.each([{ department: 'computer engineering' }, { division: 'a' }])(
    'preserves case-sensitive composite identities %j',
    (overrides) => {
      expect(
        DivisionAnalyticsResponseSchema.safeParse({
          divisions: [row, { ...row, ...overrides }],
        }).success,
      ).toBe(true);
    },
  );

  it('does not confuse composite identities containing separators', () => {
    const divisions = [
      {
        ...row,
        department: 'A|2',
        year: 3,
        division: 'B',
      },
      {
        ...row,
        department: 'A',
        year: 2,
        division: '3|B',
      },
    ];

    expect(DivisionAnalyticsResponseSchema.parse({ divisions })).toEqual({ divisions });
  });

  it('accepts distinct composite identities without requiring sorting', () => {
    const divisions = [
      { ...row, year: 4, division: 'C' },
      row,
      { ...row, year: 1, division: 'B' },
      { ...row, department: 'Information Technology' },
    ];

    expect(DivisionAnalyticsResponseSchema.parse({ divisions })).toEqual({ divisions });
  });

  it('reports every repeated composite identity at its corresponding index', () => {
    const result = DivisionAnalyticsResponseSchema.safeParse({
      divisions: [row, row, row],
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'custom',
            path: ['divisions', 1, 'division'],
            message: 'Duplicate department-year-division combination',
          }),
          expect.objectContaining({
            code: 'custom',
            path: ['divisions', 2, 'division'],
            message: 'Duplicate department-year-division combination',
          }),
        ]),
      );
    }
  });

  it('preserves count consistency for distinct composite identities', () => {
    expect(
      DivisionAnalyticsResponseSchema.safeParse({
        divisions: [
          row,
          {
            ...row,
            division: 'B',
            uniqueVisitors: 101,
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('Analytics summary duration consistency', () => {
  it.each([0, 0.01, 1, 60, 1440])(
    'rejects an empty summary with average duration %s',
    (averageDurationMinutes) => {
      expect(
        AnalyticsSummaryResponseSchema.safeParse({
          ...emptyCounts,
          averageDurationMinutes,
        }).success,
      ).toBe(false);
    },
  );

  it('reports an empty-summary duration issue on the correct field', () => {
    const result = AnalyticsSummaryResponseSchema.safeParse({
      ...emptyCounts,
      averageDurationMinutes: 60,
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'custom',
            path: ['averageDurationMinutes'],
            message: 'Average duration must be null when there are no visits',
          }),
        ]),
      );
    }
  });

  it('accepts a single visit without an available duration', () => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        totalVisits: 1,
        uniqueVisitors: 1,
        studentVisits: 1,
        facultyVisits: 0,
        averageDurationMinutes: null,
      }).success,
    ).toBe(true);
  });

  it('accepts a single visit with a genuine zero-minute duration', () => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        totalVisits: 1,
        uniqueVisitors: 1,
        studentVisits: 0,
        facultyVisits: 1,
        averageDurationMinutes: 0,
      }).success,
    ).toBe(true);
  });

  it('preserves count consistency when duration is null', () => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        ...emptyCounts,
        uniqueVisitors: 1,
        averageDurationMinutes: null,
      }).success,
    ).toBe(false);
  });

  it('preserves count consistency when duration is available', () => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        ...counts,
        facultyVisits: 21,
        averageDurationMinutes: 60,
      }).success,
    ).toBe(false);
  });

  it.each([NaN, Infinity, -Infinity])(
    'rejects nonfinite summary duration %s',
    (averageDurationMinutes) => {
      expect(
        AnalyticsSummaryResponseSchema.safeParse({
          ...counts,
          averageDurationMinutes,
        }).success,
      ).toBe(false);
    },
  );

  it('rejects a missing average duration field', () => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        ...emptyCounts,
      }).success,
    ).toBe(false);
  });

  it('rejects a numeric-string average duration', () => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        ...counts,
        averageDurationMinutes: '60',
      }).success,
    ).toBe(false);
  });

  it('preserves strict response field validation', () => {
    expect(
      AnalyticsSummaryResponseSchema.safeParse({
        ...emptyCounts,
        averageDurationMinutes: null,
        completedVisits: 0,
      }).success,
    ).toBe(false);
  });
});
