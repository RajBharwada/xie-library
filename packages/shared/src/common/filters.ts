import { z } from 'zod';

import {
  AcademicYearSchema,
  AttendanceModeSchema,
  DepartmentSchema,
  DivisionSchema,
  PersonTypeSchema,
} from './domain.js';

import { CalendarDateSchema, inclusiveCalendarDays } from './dates.js';

export const MAX_REPORTING_RANGE_DAYS = 366;

export const AcademicYearQuerySchema = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-4]$/)
      .transform(Number),
  ])
  .pipe(AcademicYearSchema);

export const ReportingFilterShape = {
  from: CalendarDateSchema,
  to: CalendarDateSchema,
  personType: PersonTypeSchema.optional(),
  department: DepartmentSchema.optional(),
  year: AcademicYearQuerySchema.optional(),
  division: DivisionSchema.optional(),
  mode: AttendanceModeSchema.optional(),
};

export const ReportingFiltersSchema = z
  .strictObject(ReportingFilterShape)
  .superRefine((filters, ctx) => {
    if (filters.from > filters.to) {
      ctx.addIssue({
        code: 'custom',
        message: 'Start date must not be after end date',
        path: ['to'],
      });
    } else if (
      CalendarDateSchema.safeParse(filters.from).success &&
      CalendarDateSchema.safeParse(filters.to).success &&
      inclusiveCalendarDays(filters.from, filters.to) > MAX_REPORTING_RANGE_DAYS
    ) {
      ctx.addIssue({
        code: 'custom',
        message: `Reporting range must not exceed ${MAX_REPORTING_RANGE_DAYS} calendar days`,
        path: ['to'],
      });
    }

    if (filters.personType === 'faculty') {
      if (filters.year !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'Academic year does not apply to faculty',
          path: ['year'],
        });
      }

      if (filters.division !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'Division does not apply to faculty',
          path: ['division'],
        });
      }
    }
  });

export type ReportingFilters = z.infer<typeof ReportingFiltersSchema>;
