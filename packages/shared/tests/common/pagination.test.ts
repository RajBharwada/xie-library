import { describe, expect, it } from 'vitest';

import {
  CursorSchema,
  PaginationQuerySchema,
  PaginationResponseSchema,
  PageSizeQuerySchema,
} from '../../src/common/pagination.js';

describe('Shared pagination contracts', () => {
  it('defaults to 50 records', () => {
    expect(PaginationQuerySchema.parse({})).toEqual({
      limit: 50,
    });
  });

  it.each([1, 50, 100, '1', '50', '100'])('accepts page size %s', (value) => {
    expect(PageSizeQuerySchema.parse(value)).toBe(Number(value));
  });

  it.each([
    0,
    -1,
    101,
    1.5,
    '',
    '0',
    '01',
    '1.5',
    '1e2',
    ' 50 ',
    '101',
    true,
    null,
    [],
    {},
    Infinity,
  ])('rejects invalid page size %s', (value) => {
    expect(PageSizeQuerySchema.safeParse(value).success).toBe(false);
  });

  it.each(['abc123', 'abc_DEF-123', 'payload.signature'])('accepts cursor syntax %s', (value) => {
    expect(CursorSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    '',
    'abc def',
    '../cursor',
    'abc=',
    '.abc',
    'abc.',
    'abc..def',
    'A'.repeat(2049),
    null,
    123,
  ])('rejects invalid cursor syntax %s', (value) => {
    expect(CursorSchema.safeParse(value).success).toBe(false);
  });

  it('accepts pagination with a cursor', () => {
    expect(
      PaginationQuerySchema.parse({
        limit: '25',
        cursor: 'payload.signature',
      }),
    ).toEqual({
      limit: 25,
      cursor: 'payload.signature',
    });
  });

  it('rejects offset pagination', () => {
    expect(
      PaginationQuerySchema.safeParse({
        limit: 50,
        offset: 100,
      }).success,
    ).toBe(false);
  });

  it('accepts a next-page cursor', () => {
    expect(
      PaginationResponseSchema.safeParse({
        nextCursor: 'next-page',
      }).success,
    ).toBe(true);
  });

  it('accepts the final page', () => {
    expect(
      PaginationResponseSchema.safeParse({
        nextCursor: null,
      }).success,
    ).toBe(true);
  });

  it('rejects a missing nextCursor field', () => {
    expect(PaginationResponseSchema.safeParse({}).success).toBe(false);
  });
});
