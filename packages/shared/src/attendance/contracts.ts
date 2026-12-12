import { z } from 'zod';

import { compareUtcTimestamps } from '../common/timestamp-comparison.js';

import {
  PersonIdentifierSchema,
  RequestIdSchema,
  VisitIdSchema,
  XieIdSchema,
} from '../common/identifiers.js';

import {
  AttendanceModeSchema,
  AttendanceSourceSchema,
  AcademicYearSchema,
  DepartmentSchema,
  DivisionSchema,
} from '../common/domain.js';

import { UtcTimestampSchema, tryGetReportingDate } from '../common/dates.js';

import { CursorSchema, PaginationQuerySchema } from '../common/pagination.js';

import { validatePageLimit } from '../common/pagination-context.js';

import { ReportingFiltersSchema } from '../common/filters.js';

import { PersonParamsSchema } from '../people/contracts.js';

const VisitBaseShape = {
  id: VisitIdSchema,
  xieId: XieIdSchema,
  fullName: z.string().trim().min(1).max(250),
  department: DepartmentSchema,
  entryAt: UtcTimestampSchema,
  exitAt: UtcTimestampSchema.nullable(),
  source: AttendanceSourceSchema,
  mode: AttendanceModeSchema,
  autoClosed: z.boolean(),
};

const StudentVisitSchema = z.strictObject({
  ...VisitBaseShape,
  personType: z.literal('student'),
  year: AcademicYearSchema,
  division: DivisionSchema,
});

const FacultyVisitSchema = z.strictObject({
  ...VisitBaseShape,
  personType: z.literal('faculty'),
  year: z.null(),
  division: z.null(),
});

export const VisitRecordSchema = z
  .discriminatedUnion('personType', [StudentVisitSchema, FacultyVisitSchema])
  .superRefine((visit, ctx) => {
    if (visit.exitAt !== null && compareUtcTimestamps(visit.exitAt, visit.entryAt) === -1) {
      ctx.addIssue({
        code: 'custom',
        path: ['exitAt'],
        message: 'Exit must not precede entry',
      });
    }

    if (visit.mode === 'entry_only' && (visit.exitAt !== null || visit.autoClosed)) {
      ctx.addIssue({
        code: 'custom',
        path: ['mode'],
        message: 'Entry-only visits cannot contain exit information',
      });
    }

    if (visit.autoClosed && visit.exitAt !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['autoClosed'],
        message: 'Automatically closed visits cannot contain an exit timestamp',
      });
    }
  });

export const VisitsQuerySchema = ReportingFiltersSchema.safeExtend({
  ...PaginationQuerySchema.shape,
});

export const VisitsResponseSchema = z.strictObject({
  visits: z.array(VisitRecordSchema).max(100),
  nextCursor: CursorSchema.nullable(),
});

export const PersonVisitsQuerySchema = VisitsQuerySchema;

export const PersonVisitsResponseSchema = VisitsResponseSchema;

export const ManualEntryRequestSchema = z.strictObject({
  requestId: RequestIdSchema,
  identifier: PersonIdentifierSchema,
});

export const ManualEntryResponseSchema = z.strictObject({
  visit: VisitRecordSchema.refine(
    (visit) => visit.source === 'manual' && visit.exitAt === null && !visit.autoClosed,
    {
      message: 'Invalid manual entry result',
    },
  ),
});

export type VisitRecord = z.infer<typeof VisitRecordSchema>;

export type VisitsQuery = z.infer<typeof VisitsQuerySchema>;

export type VisitsResponse = z.infer<typeof VisitsResponseSchema>;

export type PersonVisitsQuery = z.infer<typeof PersonVisitsQuerySchema>;

export type PersonVisitsResponse = z.infer<typeof PersonVisitsResponseSchema>;

export type ManualEntryRequest = z.infer<typeof ManualEntryRequestSchema>;

export type ManualEntryResponse = z.infer<typeof ManualEntryResponseSchema>;

export const VisitsExchangeSchema = z
  .strictObject({
    query: VisitsQuerySchema,
    response: VisitsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    validatePageLimit(query.limit, response.visits.length, 'visits', ctx);

    const seenVisitIds = new Set<string>();

    for (const [index, visit] of response.visits.entries()) {
      const path = ['response', 'visits', index];

      if (seenVisitIds.has(visit.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'id'],
          message: 'Duplicate visit identifier',
        });
      }

      seenVisitIds.add(visit.id);

      const reportingDate = tryGetReportingDate(visit.entryAt);

      if (reportingDate === null) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'entryAt'],
          message: 'Unable to determine visit reporting date',
        });
      } else if (reportingDate < query.from || reportingDate > query.to) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'entryAt'],
          message: 'Visit falls outside the requested reporting range',
        });
      }

      const filterFields = ['personType', 'department', 'year', 'division', 'mode'] as const;

      for (const field of filterFields) {
        const expected = query[field];

        if (expected !== undefined && visit[field] !== expected) {
          ctx.addIssue({
            code: 'custom',
            path: [...path, field],
            message: `Visit does not match the requested ${field} filter`,
          });
        }
      }
    }
  });

export const PersonVisitsExchangeSchema = VisitsExchangeSchema.safeExtend({
  params: PersonParamsSchema,
}).superRefine(({ params, response }, ctx) => {
  for (const [index, visit] of response.visits.entries()) {
    if (visit.xieId !== params.xieId) {
      ctx.addIssue({
        code: 'custom',
        path: ['response', 'visits', index, 'xieId'],
        message: 'Visit does not belong to the requested person',
      });
    }
  }
});

export type VisitsExchange = z.infer<typeof VisitsExchangeSchema>;

export type PersonVisitsExchange = z.infer<typeof PersonVisitsExchangeSchema>;
