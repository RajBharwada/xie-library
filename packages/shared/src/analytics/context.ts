import type { z } from 'zod';

import type { ReportingFilters } from '../common/filters.js';

type IssuePath = (string | number)[];

type PersonTypeCounts = {
  studentVisits: number;
  facultyVisits: number;
};

type DurationClassifications = {
  entryOnlyVisits: number;
  completedVisits: number;
  openVisits: number;
  autoClosedVisits: number;
};

type DivisionIdentity = {
  department: string;
  year: number;
  division: string;
  totalVisits: number;
};

export function validatePersonTypeCounts(
  query: ReportingFilters,
  counts: PersonTypeCounts,
  path: IssuePath,
  ctx: z.RefinementCtx,
): void {
  const studentsOnly =
    query.personType === 'student' || query.year !== undefined || query.division !== undefined;

  if (studentsOnly && counts.facultyVisits !== 0) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'facultyVisits'],
      message: 'Faculty visits are excluded by the requested filters',
    });
  }

  if (query.personType === 'faculty' && counts.studentVisits !== 0) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'studentVisits'],
      message: 'Student visits are excluded by the requested filters',
    });
  }
}

export function validateReportingDate(
  query: ReportingFilters,
  date: string,
  path: IssuePath,
  ctx: z.RefinementCtx,
): void {
  if (date < query.from || date > query.to) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: 'Analytics date falls outside the requested reporting range',
    });
  }
}

export function validateDepartmentFilter(
  query: ReportingFilters,
  department: string,
  path: IssuePath,
  ctx: z.RefinementCtx,
): void {
  if (query.department !== undefined && department !== query.department) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: 'Department does not match the requested filter',
    });
  }
}

export function validateDivisionFilters(
  query: ReportingFilters,
  row: DivisionIdentity,
  path: IssuePath,
  ctx: z.RefinementCtx,
): void {
  validateDepartmentFilter(query, row.department, [...path, 'department'], ctx);

  if (query.year !== undefined && row.year !== query.year) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'year'],
      message: 'Academic year does not match the requested filter',
    });
  }

  if (query.division !== undefined && row.division !== query.division) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'division'],
      message: 'Division does not match the requested filter',
    });
  }

  if (query.personType === 'faculty' && row.totalVisits !== 0) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'totalVisits'],
      message: 'Faculty visits cannot contribute to student division analytics',
    });
  }
}

export function validateDurationMode(
  query: ReportingFilters,
  response: DurationClassifications,
  path: IssuePath,
  ctx: z.RefinementCtx,
): void {
  if (query.mode === 'entry_only') {
    const excludedFields = ['completedVisits', 'openVisits', 'autoClosedVisits'] as const;

    for (const field of excludedFields) {
      if (response[field] !== 0) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, field],
          message: 'Visit classification is excluded by entry-only mode',
        });
      }
    }
  }

  if (query.mode === 'entry_exit' && response.entryOnlyVisits !== 0) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'entryOnlyVisits'],
      message: 'Entry-only visits are excluded by entry-exit mode',
    });
  }
}
