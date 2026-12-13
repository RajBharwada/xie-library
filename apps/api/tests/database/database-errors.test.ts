import { describe, expect, it } from 'vitest';

import {
  DatabaseError,
  getDatabaseErrorCode,
  normalizeDatabaseError,
} from '../../src/lib/database/errors.js';

describe('Database error normalization', () => {
  it.each([
    '08000',
    '08003',
    '08006',
    '57P01',
    '57P02',
    '57P03',
    '53300',
    'ECONNREFUSED',
    'ECONNRESET',
    'EPIPE',
    'ENOTFOUND',
    'EAI_AGAIN',
  ])('normalizes unavailable error %s', (code) => {
    const error = normalizeDatabaseError({ code });

    expect(error.code).toBe('DATABASE_UNAVAILABLE');

    expect(error.retryable).toBe(false);
  });

  it.each(['57014', '55P03', 'ETIMEDOUT'])('normalizes timeout %s', (code) => {
    expect(normalizeDatabaseError({ code }).code).toBe('DATABASE_TIMEOUT');
  });

  it.each(['40001', '40P01'])('classifies transaction conflict %s', (code) => {
    const error = normalizeDatabaseError({ code });

    expect(error.code).toBe('DATABASE_CONFLICT');

    expect(error.retryable).toBe(true);
  });

  it.each(['23502', '23503', '23505', '23514', '23P01'])(
    'normalizes constraint error %s',
    (code) => {
      expect(normalizeDatabaseError({ code }).code).toBe('DATABASE_CONSTRAINT_VIOLATION');
    },
  );

  it.each(['42501', '28P01', '28000'])('normalizes permission error %s', (code) => {
    expect(normalizeDatabaseError({ code }).code).toBe('DATABASE_PERMISSION_DENIED');
  });

  it.each([null, undefined, 42, 'unknown', {}, { code: 123 }, { code: 'XX000' }])(
    'handles unknown error values',
    (value) => {
      expect(normalizeDatabaseError(value).code).toBe('DATABASE_ERROR');
    },
  );

  it('preserves normalized database errors', () => {
    const error = new DatabaseError('DATABASE_IDENTITY_INVALID');

    expect(normalizeDatabaseError(error)).toBe(error);
  });

  it('does not expose database error details', () => {
    const error = normalizeDatabaseError({
      code: '23505',
      message: 'synthetic private message',
      detail: 'synthetic private data',
      query: 'SELECT synthetic_secret',
    });

    expect(error.message).toBe('DATABASE_CONSTRAINT_VIOLATION');

    expect(error).not.toHaveProperty('detail');
    expect(error).not.toHaveProperty('query');
    expect(error).not.toHaveProperty('cause');
  });

  it('extracts a string error code', () => {
    expect(
      getDatabaseErrorCode({
        code: '23505',
      }),
    ).toBe('23505');
  });

  it('rejects non-string error codes', () => {
    expect(
      getDatabaseErrorCode({
        code: 123,
      }),
    ).toBeUndefined();
  });
});
