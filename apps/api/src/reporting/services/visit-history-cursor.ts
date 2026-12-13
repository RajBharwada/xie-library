import { createHash } from 'node:crypto';

import {
  CursorSchema,
  UtcTimestampSchema,
  VisitIdSchema,
  type VisitsQuery,
} from '@xie-library/shared';

import { AppError } from '../../lib/errors.js';

import type { VisitHistoryPosition } from '../repositories/postgres-visit-history.repository.js';

function filterFingerprint(query: VisitsQuery, xieId: string | null): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        'visit-history-v1',
        query.from,
        query.to,
        query.personType ?? null,
        query.department ?? null,
        query.year ?? null,
        query.division ?? null,
        query.mode ?? null,
        xieId,
      ]),
      'utf8',
    )
    .digest('hex');
}

function invalidCursor(): never {
  throw new AppError(400, 'VALIDATION_ERROR', 'Invalid pagination cursor');
}

export function encodeVisitHistoryCursor(
  query: VisitsQuery,
  xieId: string | null,
  position: VisitHistoryPosition,
): string {
  const payload = {
    v: 1,
    scope: 'visit-history',
    filters: filterFingerprint(query, xieId),
    entryAt: UtcTimestampSchema.parse(position.entryAt),
    id: VisitIdSchema.parse(position.id),
  };

  return CursorSchema.parse(Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url'));
}

export function decodeVisitHistoryCursor(
  cursor: string,
  query: VisitsQuery,
  xieId: string | null,
): VisitHistoryPosition {
  if (!CursorSchema.safeParse(cursor).success || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    return invalidCursor();
  }

  try {
    const bytes = Buffer.from(cursor, 'base64url');

    if (bytes.toString('base64url') !== cursor) {
      return invalidCursor();
    }

    const parsed: unknown = JSON.parse(bytes.toString('utf8'));

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return invalidCursor();
    }

    const value = parsed as Record<string, unknown>;

    if (
      Object.keys(value).length !== 5 ||
      value.v !== 1 ||
      value.scope !== 'visit-history' ||
      value.filters !== filterFingerprint(query, xieId)
    ) {
      return invalidCursor();
    }

    const entryAt = UtcTimestampSchema.safeParse(value.entryAt);

    const id = VisitIdSchema.safeParse(value.id);

    if (!entryAt.success || !id.success) {
      return invalidCursor();
    }

    const position = {
      entryAt: entryAt.data,
      id: id.data,
    };

    if (encodeVisitHistoryCursor(query, xieId, position) !== cursor) {
      return invalidCursor();
    }

    return position;
  } catch {
    return invalidCursor();
  }
}
