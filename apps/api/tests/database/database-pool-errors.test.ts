import { describe, expect, it } from 'vitest';

import {
  DatabaseError,
  normalizeDatabaseError,
  normalizePoolError,
} from '../../src/lib/database/errors.js';

describe('Pool error normalization', () => {
  it.each([
    'timeout exceeded when trying to connect',
    'Connection terminated due to connection timeout',
  ])('normalizes known driver timeout: %s', (message) => {
    const error = normalizePoolError(new Error(message));

    expect(error).toBeInstanceOf(DatabaseError);

    expect(error.code).toBe('DATABASE_TIMEOUT');

    expect(error.message).toBe('DATABASE_TIMEOUT');

    expect(error.retryable).toBe(false);
  });

  it.each([
    'timeout',
    'connection timeout',
    'query timeout',
    'unexpected timeout exceeded when trying to connect',
    'timeout exceeded when trying to connect again',
    'TIMEOUT EXCEEDED WHEN TRYING TO CONNECT',
  ])('does not broadly classify message: %s', (message) => {
    expect(normalizePoolError(new Error(message)).code).toBe('DATABASE_ERROR');
  });

  it.each([
    ['ECONNREFUSED', 'DATABASE_UNAVAILABLE'],
    ['ECONNRESET', 'DATABASE_UNAVAILABLE'],
    ['ETIMEDOUT', 'DATABASE_TIMEOUT'],
    ['57014', 'DATABASE_TIMEOUT'],
    ['55P03', 'DATABASE_TIMEOUT'],
    ['40001', 'DATABASE_CONFLICT'],
    ['23505', 'DATABASE_CONSTRAINT_VIOLATION'],
    ['42501', 'DATABASE_PERMISSION_DENIED'],
  ])('preserves existing mapping for %s', (code, expected) => {
    expect(normalizePoolError({ code }).code).toBe(expected);
  });

  it('preserves an already normalized error', () => {
    const original = new DatabaseError('DATABASE_IDENTITY_INVALID');

    expect(normalizePoolError(original)).toBe(original);
  });

  it('preserves an explicit network error code', () => {
    const original = Object.assign(new Error('timeout exceeded when trying to connect'), {
      code: 'ECONNREFUSED',
    });

    expect(normalizePoolError(original).code).toBe('DATABASE_UNAVAILABLE');
  });

  it('does not override an unknown explicit error code', () => {
    const original = Object.assign(new Error('timeout exceeded when trying to connect'), {
      code: 'XX000',
    });

    expect(normalizePoolError(original).code).toBe('DATABASE_ERROR');
  });

  it('does not expose nested driver errors', () => {
    const original = new Error('Connection terminated due to connection timeout', {
      cause: new Error('synthetic private connection information'),
    });

    const normalized = normalizePoolError(original);

    expect(normalized.message).toBe('DATABASE_TIMEOUT');

    expect(normalized).not.toHaveProperty('cause');

    expect(JSON.stringify(normalized)).not.toContain('synthetic private');
  });

  it('does not classify plain strings as driver errors', () => {
    expect(normalizePoolError('timeout exceeded when trying to connect').code).toBe(
      'DATABASE_ERROR',
    );
  });

  it('does not classify arbitrary objects as driver errors', () => {
    expect(
      normalizePoolError({
        message: 'timeout exceeded when trying to connect',
      }).code,
    ).toBe('DATABASE_ERROR');
  });

  it('keeps the generic SQL error normalizer unchanged', () => {
    expect(normalizeDatabaseError(new Error('timeout exceeded when trying to connect')).code).toBe(
      'DATABASE_ERROR',
    );
  });
});
