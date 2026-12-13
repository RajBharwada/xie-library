import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const studentFingerprint = createHash('sha256')
  .update(JSON.stringify(['people-search-v1', 'Student']), 'utf8')
  .digest('hex');

import { encodePeopleCursor, decodePeopleCursor } from '../../src/people/services/people-cursor.js';

describe('People search cursor', () => {
  it('round trips the exact identifier', () => {
    const cursor = encodePeopleCursor('Student', '000123');

    expect(decodePeopleCursor(cursor, 'Student')).toBe('000123');
  });

  it('supports Unicode identifiers and search terms', () => {
    const cursor = encodePeopleCursor('विद्यार्थी', 'XIE-学生');

    expect(decodePeopleCursor(cursor, 'विद्यार्थी')).toBe('XIE-学生');
  });

  it('supports maximum-length Unicode values', () => {
    const query = '界'.repeat(128);
    const identifier = '学'.repeat(128);

    expect(decodePeopleCursor(encodePeopleCursor(query, identifier), query)).toBe(identifier);
  });

  it('rejects a different search query', () => {
    const cursor = encodePeopleCursor('Student', '000123');

    expect(() => decodePeopleCursor(cursor, 'Faculty')).toThrow('Invalid pagination cursor');
  });

  it.each(['', '!', 'a', 'e30', 'abc.def', 'a'.repeat(2049)])(
    'rejects malformed cursor %s',
    (cursor) => {
      expect(() => decodePeopleCursor(cursor, 'Student')).toThrow('Invalid pagination cursor');
    },
  );

  it.each([
    { v: 2 },
    { scope: 'attendance' },
    { after: '' },
    { after: ' 000123 ' },
    { after: 123 },
    { unexpected: true },
  ])('rejects incompatible payloads', (override) => {
    const cursor = Buffer.from(
      JSON.stringify({
        v: 1,
        scope: 'people-search',
        q: studentFingerprint,
        after: '000123',
        ...override,
      }),
    ).toString('base64url');

    expect(() => decodePeopleCursor(cursor, 'Student')).toThrow('Invalid pagination cursor');
  });

  it('rejects noncanonical serialization', () => {
    const cursor = Buffer.from(
      JSON.stringify({
        scope: 'people-search',
        v: 1,
        q: studentFingerprint,
        after: '000123',
      }),
    ).toString('base64url');

    expect(() => decodePeopleCursor(cursor, 'Student')).toThrow('Invalid pagination cursor');
  });
});
