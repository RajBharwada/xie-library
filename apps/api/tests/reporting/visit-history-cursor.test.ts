import { describe, expect, it } from 'vitest';

import { VisitsQuerySchema } from '@xie-library/shared';

import {
  encodeVisitHistoryCursor,
  decodeVisitHistoryCursor,
} from '../../src/reporting/services/visit-history-cursor.js';

const filters = VisitsQuerySchema.parse({
  from: '2026-12-01',
  to: '2026-12-13',
  limit: 10,
});

const position = {
  entryAt: '2026-12-12T18:30:00.123456Z',
  id: '9007199254740993',
};

describe('Visit history cursor', () => {
  it('preserves exact timestamp and identifier', () => {
    const cursor = encodeVisitHistoryCursor(filters, null, position);

    expect(decodeVisitHistoryCursor(cursor, filters, null)).toEqual(position);
  });

  it('allows changing the page size', () => {
    const cursor = encodeVisitHistoryCursor(filters, null, position);

    expect(decodeVisitHistoryCursor(cursor, { ...filters, limit: 50 }, null)).toEqual(position);
  });

  it.each([
    { from: '2026-12-02' },
    { to: '2026-12-14' },
    { personType: 'student' },
    { department: 'Computer Engineering' },
    { year: 2 },
    { division: 'A' },
    { mode: 'entry_exit' },
  ])('rejects changed reporting filters', (change) => {
    const cursor = encodeVisitHistoryCursor(filters, null, position);

    const changed = VisitsQuerySchema.parse({
      ...filters,
      ...change,
    });

    expect(() => decodeVisitHistoryCursor(cursor, changed, null)).toThrow(
      'Invalid pagination cursor',
    );
  });

  it('binds pagination to the requested person', () => {
    const cursor = encodeVisitHistoryCursor(filters, '000123', position);

    expect(decodeVisitHistoryCursor(cursor, filters, '000123')).toEqual(position);

    expect(() => decodeVisitHistoryCursor(cursor, filters, '000456')).toThrow();

    expect(() => decodeVisitHistoryCursor(cursor, filters, null)).toThrow();
  });

  it.each(['', '!', 'a', 'e30', 'abc.def', 'a'.repeat(2049)])(
    'rejects malformed cursors',
    (cursor) => {
      expect(() => decodeVisitHistoryCursor(cursor, filters, null)).toThrow(
        'Invalid pagination cursor',
      );
    },
  );

  it('rejects incompatible cursor versions', () => {
    const cursor = encodeVisitHistoryCursor(filters, null, position);

    const payload = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));

    payload.v = 2;

    const modified = Buffer.from(JSON.stringify(payload)).toString('base64url');

    expect(() => decodeVisitHistoryCursor(modified, filters, null)).toThrow();
  });
});
