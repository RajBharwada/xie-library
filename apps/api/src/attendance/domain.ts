import {
  VisitRecordSchema,
  UtcTimestampSchema,
  compareUtcTimestamps,
  type VisitRecord,
} from '@xie-library/shared';

export type VisitClassification = 'entry_only' | 'open' | 'completed' | 'auto_closed';

export function classifyVisit(input: VisitRecord): VisitClassification {
  const visit = VisitRecordSchema.parse(input);

  if (visit.mode === 'entry_only') {
    return 'entry_only';
  }

  if (visit.autoClosed) {
    return 'auto_closed';
  }

  return visit.exitAt === null ? 'open' : 'completed';
}

export function canRecordExit(input: VisitRecord, exitAt: string): boolean {
  const visit = VisitRecordSchema.parse(input);
  const timestamp = UtcTimestampSchema.parse(exitAt);

  if (classifyVisit(visit) !== 'open') {
    return false;
  }

  const comparison = compareUtcTimestamps(timestamp, visit.entryAt);

  return comparison === 0 || comparison === 1;
}

export function canAutomaticallyClose(input: VisitRecord): boolean {
  return classifyVisit(input) === 'open';
}

export function isDurationEligible(input: VisitRecord): boolean {
  return classifyVisit(input) === 'completed';
}
