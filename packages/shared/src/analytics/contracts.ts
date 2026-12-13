import { z } from 'zod';

import { validatePageLimit } from '../common/pagination-context.js';

import {
  validateDepartmentFilter,
  validateDivisionFilters,
  validateDurationMode,
  validatePersonTypeCounts,
  validateReportingDate,
} from './context.js';

import { CalendarDateSchema } from '../common/dates.js';

import { AcademicYearSchema, DepartmentSchema, DivisionSchema } from '../common/domain.js';

import { XieIdSchema } from '../common/identifiers.js';

import { ReportingFiltersSchema } from '../common/filters.js';

import {
  AnalyticsCountSchema,
  AnalyticsCountBreakdownSchema,
  AnalyticsHourSchema,
  DurationMinutesSchema,
  NullableDurationMinutesSchema,
} from './common.js';

export const AnalyticsQuerySchema = ReportingFiltersSchema;

export const AnalyticsSummaryResponseSchema = AnalyticsCountBreakdownSchema.safeExtend({
  averageDurationMinutes: NullableDurationMinutesSchema,
}).superRefine((summary, ctx) => {
  if (summary.totalVisits === 0 && summary.averageDurationMinutes !== null) {
    ctx.addIssue({
      code: 'custom',
      path: ['averageDurationMinutes'],
      message: 'Average duration must be null when there are no visits',
    });
  }
});

export const DailyAnalyticsRowSchema = AnalyticsCountBreakdownSchema.safeExtend({
  date: CalendarDateSchema,
});

export const DailyAnalyticsResponseSchema = z
  .strictObject({
    daily: z.array(DailyAnalyticsRowSchema),
  })
  .superRefine(({ daily }, ctx) => {
    for (let i = 1; i < daily.length; i++) {
      if (daily[i]!.date <= daily[i - 1]!.date) {
        ctx.addIssue({
          code: 'custom',
          path: ['daily', i, 'date'],
          message: 'Daily rows must be unique and chronological',
        });
      }
    }
  });

export const DepartmentAnalyticsRowSchema = AnalyticsCountBreakdownSchema.safeExtend({
  department: DepartmentSchema,
});

export const DepartmentAnalyticsResponseSchema = z
  .strictObject({
    departments: z.array(DepartmentAnalyticsRowSchema),
  })
  .superRefine(({ departments }, ctx) => {
    const seen = new Set<string>();

    departments.forEach((row, index) => {
      if (seen.has(row.department)) {
        ctx.addIssue({
          code: 'custom',
          path: ['departments', index, 'department'],
          message: 'Duplicate department',
        });
      }

      seen.add(row.department);
    });
  });

export const DivisionAnalyticsRowSchema = z
  .strictObject({
    department: DepartmentSchema,
    year: AcademicYearSchema,
    division: DivisionSchema,
    totalVisits: AnalyticsCountSchema,
    uniqueVisitors: AnalyticsCountSchema,
  })
  .superRefine((row, ctx) => {
    if (row.uniqueVisitors > row.totalVisits || (row.totalVisits > 0 && row.uniqueVisitors === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['uniqueVisitors'],
        message: 'Invalid unique visitor count',
      });
    }
  });

export const DivisionAnalyticsResponseSchema = z
  .strictObject({
    divisions: z.array(DivisionAnalyticsRowSchema),
  })
  .superRefine(({ divisions }, ctx) => {
    const seen = new Set<string>();

    divisions.forEach((row, index) => {
      const identity = JSON.stringify([row.department, row.year, row.division]);

      if (seen.has(identity)) {
        ctx.addIssue({
          code: 'custom',
          path: ['divisions', index, 'division'],
          message: 'Duplicate department-year-division combination',
        });
      }

      seen.add(identity);
    });
  });

export const HourlyAnalyticsRowSchema = AnalyticsCountBreakdownSchema.safeExtend({
  hour: AnalyticsHourSchema,
});

export const HourlyAnalyticsResponseSchema = z
  .strictObject({
    hours: z.array(HourlyAnalyticsRowSchema).length(24),
  })
  .superRefine(({ hours }, ctx) => {
    hours.forEach((row, index) => {
      if (row.hour !== index) {
        ctx.addIssue({
          code: 'custom',
          path: ['hours', index, 'hour'],
          message: 'Expected ordered hours from 0 to 23',
        });
      }
    });
  });

export const DurationAnalyticsResponseSchema = z
  .strictObject({
    totalVisits: AnalyticsCountSchema,
    entryOnlyVisits: AnalyticsCountSchema,
    completedVisits: AnalyticsCountSchema,
    openVisits: AnalyticsCountSchema,
    autoClosedVisits: AnalyticsCountSchema,
    averageDurationMinutes: NullableDurationMinutesSchema,
    minimumDurationMinutes: NullableDurationMinutesSchema,
    maximumDurationMinutes: NullableDurationMinutesSchema,
  })
  .superRefine((value, ctx) => {
    const classified =
      value.entryOnlyVisits + value.completedVisits + value.openVisits + value.autoClosedVisits;

    if (classified !== value.totalVisits) {
      ctx.addIssue({
        code: 'custom',
        path: ['totalVisits'],
        message: 'Duration classifications do not match total visits',
      });
    }

    const {
      averageDurationMinutes: average,
      minimumDurationMinutes: minimum,
      maximumDurationMinutes: maximum,
    } = value;

    if (value.completedVisits === 0) {
      if (average !== null || minimum !== null || maximum !== null) {
        ctx.addIssue({
          code: 'custom',
          message: 'Duration statistics must be null without completed visits',
        });
      }

      return;
    }

    if (average === null || minimum === null || maximum === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Completed visits require duration statistics',
      });

      return;
    }

    if (minimum > average || average > maximum) {
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid duration statistic ordering',
      });
    }
  });

export const TopVisitorsLimitSchema = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-9][0-9]*$/)
      .transform(Number),
  ])
  .pipe(z.number().int().min(1).max(100))
  .default(10);

export const TopVisitorsQuerySchema = ReportingFiltersSchema.safeExtend({
  limit: TopVisitorsLimitSchema,
});

export const TopVisitorSchema = z.strictObject({
  xieId: XieIdSchema,
  fullName: z.string().trim().min(1).max(250),
  totalVisits: AnalyticsCountSchema.refine((count) => count > 0),
});

export const TopVisitorsResponseSchema = z
  .strictObject({
    visitors: z.array(TopVisitorSchema).max(100),
  })
  .superRefine(({ visitors }, ctx) => {
    const seen = new Set<string>();

    visitors.forEach((visitor, index) => {
      if (seen.has(visitor.xieId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['visitors', index, 'xieId'],
          message: 'Duplicate visitor',
        });
      }

      seen.add(visitor.xieId);

      if (index > 0 && visitor.totalVisits > visitors[index - 1]!.totalVisits) {
        ctx.addIssue({
          code: 'custom',
          path: ['visitors', index, 'totalVisits'],
          message: 'Visitors must be ordered by visit count',
        });
      }
    });
  });

export type AnalyticsQuery = z.infer<typeof AnalyticsQuerySchema>;

export type AnalyticsSummaryResponse = z.infer<typeof AnalyticsSummaryResponseSchema>;

export type DailyAnalyticsResponse = z.infer<typeof DailyAnalyticsResponseSchema>;

export type DepartmentAnalyticsResponse = z.infer<typeof DepartmentAnalyticsResponseSchema>;

export type DivisionAnalyticsResponse = z.infer<typeof DivisionAnalyticsResponseSchema>;

export type HourlyAnalyticsResponse = z.infer<typeof HourlyAnalyticsResponseSchema>;

export type DurationAnalyticsResponse = z.infer<typeof DurationAnalyticsResponseSchema>;

export type TopVisitorsQuery = z.infer<typeof TopVisitorsQuerySchema>;

export type TopVisitorsResponse = z.infer<typeof TopVisitorsResponseSchema>;

export const DURATION_BUCKETS = [
  'under_15',
  '15_to_30',
  '30_to_60',
  '60_to_120',
  '120_to_240',
  '240_plus',
] as const;

export const DurationBucketSchema = z.enum(DURATION_BUCKETS);

export type DurationBucket = z.infer<typeof DurationBucketSchema>;

export function getDurationBucket(durationMinutes: number): DurationBucket {
  if (!Number.isFinite(durationMinutes) || durationMinutes < 0) {
    throw new RangeError('Duration must be a finite nonnegative number');
  }

  if (durationMinutes < 15) return 'under_15';
  if (durationMinutes < 30) return '15_to_30';
  if (durationMinutes < 60) return '30_to_60';
  if (durationMinutes < 120) return '60_to_120';
  if (durationMinutes < 240) return '120_to_240';

  return '240_plus';
}

export const DurationDistributionRowSchema = z.strictObject({
  bucket: DurationBucketSchema,
  visitCount: AnalyticsCountSchema,
});

export const DurationDistributionResponseSchema = DurationAnalyticsResponseSchema.safeExtend({
  distribution: z.array(DurationDistributionRowSchema).length(DURATION_BUCKETS.length),
}).superRefine((response, ctx) => {
  for (const [index, expectedBucket] of DURATION_BUCKETS.entries()) {
    const row = response.distribution[index];

    if (row && row.bucket !== expectedBucket) {
      ctx.addIssue({
        code: 'custom',
        path: ['distribution', index, 'bucket'],
        message: `Expected duration bucket ${expectedBucket}`,
      });
    }
  }

  const validCounts =
    AnalyticsCountSchema.safeParse(response.completedVisits).success &&
    response.distribution.every((row) => AnalyticsCountSchema.safeParse(row.visitCount).success);

  if (validCounts) {
    const distributedVisits = response.distribution.reduce(
      (total, row) => total + BigInt(row.visitCount),
      0n,
    );

    if (distributedVisits !== BigInt(response.completedVisits)) {
      ctx.addIssue({
        code: 'custom',
        path: ['distribution'],
        message: 'Duration distribution must equal completed visits',
      });
    }
  }

  const minimum = DurationMinutesSchema.safeParse(response.minimumDurationMinutes);

  const maximum = DurationMinutesSchema.safeParse(response.maximumDurationMinutes);

  if (validCounts && minimum.success && maximum.success) {
    const minimumBucket = getDurationBucket(minimum.data);

    const maximumBucket = getDurationBucket(maximum.data);

    const occupiedBuckets = response.distribution.filter((row) => row.visitCount > 0);

    if (occupiedBuckets[0]?.bucket !== minimumBucket) {
      ctx.addIssue({
        code: 'custom',
        path: ['minimumDurationMinutes'],
        message: 'Minimum duration must match the first occupied bucket',
      });
    }

    if (occupiedBuckets.at(-1)?.bucket !== maximumBucket) {
      ctx.addIssue({
        code: 'custom',
        path: ['maximumDurationMinutes'],
        message: 'Maximum duration must match the last occupied bucket',
      });
    }
  }
});

export type DurationDistributionRow = z.infer<typeof DurationDistributionRowSchema>;

export type DurationDistributionResponse = z.infer<typeof DurationDistributionResponseSchema>;

export const AnalyticsSummaryExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: AnalyticsSummaryResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    validatePersonTypeCounts(query, response, ['response'], ctx);

    if (query.mode === 'entry_only' && response.averageDurationMinutes !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['response', 'averageDurationMinutes'],
        message: 'Average duration must be null for entry-only analytics',
      });
    }
  });

export const DailyAnalyticsExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: DailyAnalyticsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    for (const [index, row] of response.daily.entries()) {
      const path = ['response', 'daily', index];

      validateReportingDate(query, row.date, [...path, 'date'], ctx);

      validatePersonTypeCounts(query, row, path, ctx);
    }
  });

export const DepartmentAnalyticsExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: DepartmentAnalyticsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    for (const [index, row] of response.departments.entries()) {
      const path = ['response', 'departments', index];

      validateDepartmentFilter(query, row.department, [...path, 'department'], ctx);

      validatePersonTypeCounts(query, row, path, ctx);
    }
  });

export const DivisionAnalyticsExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: DivisionAnalyticsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    for (const [index, row] of response.divisions.entries()) {
      validateDivisionFilters(query, row, ['response', 'divisions', index], ctx);
    }
  });

export const HourlyAnalyticsExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: HourlyAnalyticsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    for (const [index, row] of response.hours.entries()) {
      validatePersonTypeCounts(query, row, ['response', 'hours', index], ctx);
    }
  });

export const DurationAnalyticsExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: DurationAnalyticsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    validateDurationMode(query, response, ['response'], ctx);
  });

export const DurationDistributionExchangeSchema = DurationAnalyticsExchangeSchema.safeExtend({
  response: DurationDistributionResponseSchema,
});

export const TopVisitorsExchangeSchema = z
  .strictObject({
    query: TopVisitorsQuerySchema,
    response: TopVisitorsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    validatePageLimit(query.limit, response.visitors.length, 'visitors', ctx);
  });

export type AnalyticsSummaryExchange = z.infer<typeof AnalyticsSummaryExchangeSchema>;

export type DailyAnalyticsExchange = z.infer<typeof DailyAnalyticsExchangeSchema>;

export type DepartmentAnalyticsExchange = z.infer<typeof DepartmentAnalyticsExchangeSchema>;

export type DivisionAnalyticsExchange = z.infer<typeof DivisionAnalyticsExchangeSchema>;

export type HourlyAnalyticsExchange = z.infer<typeof HourlyAnalyticsExchangeSchema>;

export type DurationAnalyticsExchange = z.infer<typeof DurationAnalyticsExchangeSchema>;

export type DurationDistributionExchange = z.infer<typeof DurationDistributionExchangeSchema>;

export type TopVisitorsExchange = z.infer<typeof TopVisitorsExchangeSchema>;
