import { z } from 'zod';

export const AnalyticsCountSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const DurationMinutesSchema = z.number().finite().nonnegative();

export const NullableDurationMinutesSchema = DurationMinutesSchema.nullable();

export const AnalyticsHourSchema = z.number().int().min(0).max(23);

export const AnalyticsCountBreakdownSchema = z
  .strictObject({
    totalVisits: AnalyticsCountSchema,
    uniqueVisitors: AnalyticsCountSchema,
    studentVisits: AnalyticsCountSchema,
    facultyVisits: AnalyticsCountSchema,
  })
  .superRefine((value, ctx) => {
    if (value.studentVisits + value.facultyVisits !== value.totalVisits) {
      ctx.addIssue({
        code: 'custom',
        path: ['totalVisits'],
        message: 'Visit breakdown does not match total visits',
      });
    }

    if (value.uniqueVisitors > value.totalVisits) {
      ctx.addIssue({
        code: 'custom',
        path: ['uniqueVisitors'],
        message: 'Unique visitors cannot exceed total visits',
      });
    }

    if (value.totalVisits > 0 && value.uniqueVisitors === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['uniqueVisitors'],
        message: 'Nonempty visits must contain visitors',
      });
    }
  });

export type AnalyticsCountBreakdown = z.infer<typeof AnalyticsCountBreakdownSchema>;
