import { createHash } from 'node:crypto';

import { CursorSchema, XieIdSchema } from '@xie-library/shared';

import { AppError } from '../../lib/errors.js';

interface PeopleCursor {
  v: 1;
  scope: 'people-search';
  q: string;
  after: string;
}

function queryFingerprint(query: string): string {
  return createHash('sha256')
    .update(JSON.stringify(['people-search-v1', query]), 'utf8')
    .digest('hex');
}

function invalidCursor(): never {
  throw new AppError(400, 'VALIDATION_ERROR', 'Invalid pagination cursor');
}

export function encodePeopleCursor(query: string, after: string): string {
  const payload: PeopleCursor = {
    v: 1,
    scope: 'people-search',
    q: queryFingerprint(query),
    after: XieIdSchema.parse(after),
  };

  return CursorSchema.parse(Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url'));
}

export function decodePeopleCursor(cursor: string, query: string): string {
  if (!CursorSchema.safeParse(cursor).success || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    return invalidCursor();
  }

  try {
    const bytes = Buffer.from(cursor, 'base64url');

    if (bytes.toString('base64url') !== cursor) {
      return invalidCursor();
    }

    const payload: unknown = JSON.parse(bytes.toString('utf8'));

    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      return invalidCursor();
    }

    const value = payload as Record<string, unknown>;

    if (
      Object.keys(value).length !== 4 ||
      value.v !== 1 ||
      value.scope !== 'people-search' ||
      value.q !== queryFingerprint(query)
    ) {
      return invalidCursor();
    }

    const after = XieIdSchema.safeParse(value.after);

    if (!after.success || after.data !== value.after) {
      return invalidCursor();
    }

    if (encodePeopleCursor(query, after.data) !== cursor) {
      return invalidCursor();
    }

    return after.data;
  } catch {
    return invalidCursor();
  }
}
