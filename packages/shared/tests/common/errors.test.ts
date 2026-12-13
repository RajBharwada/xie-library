import { describe, expect, it } from 'vitest';

import {
  ApiErrorResponseSchema,
  ErrorCodeSchema,
  ErrorMessageSchema,
} from '../../src/common/errors.js';

describe('Shared API error contracts', () => {
  it.each([
    'VALIDATION_ERROR',
    'UNAUTHENTICATED',
    'FORBIDDEN',
    'PERSON_NOT_FOUND',
    'PERSON_INACTIVE',
    'DUPLICATE_ENTRY',
    'IDEMPOTENCY_CONFLICT',
    'RATE_LIMITED',
    'SERVICE_UNAVAILABLE',
    'INTERNAL_ERROR',
  ])('accepts error code %s', (code) => {
    expect(ErrorCodeSchema.safeParse(code).success).toBe(true);
  });

  it.each([
    '',
    'invalid',
    'Invalid_Error',
    'INVALID ERROR',
    '_ERROR',
    'ERROR_',
    'ERROR__CODE',
    '1ERROR',
    'ERROR-CODE',
    'A'.repeat(129),
    null,
    123,
  ])('rejects invalid error code %s', (code) => {
    expect(ErrorCodeSchema.safeParse(code).success).toBe(false);
  });

  it('accepts a valid error response', () => {
    expect(
      ApiErrorResponseSchema.safeParse({
        error: {
          code: 'PERSON_NOT_FOUND',
          message: 'Person not found.',
        },
      }).success,
    ).toBe(true);
  });

  it('rejects additional top-level fields', () => {
    expect(
      ApiErrorResponseSchema.safeParse({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An error occurred.',
        },
        stack: 'Internal stack trace',
      }).success,
    ).toBe(false);
  });

  it('rejects additional internal error fields', () => {
    expect(
      ApiErrorResponseSchema.safeParse({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An error occurred.',
          details: 'Internal database information',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects missing error messages', () => {
    expect(
      ApiErrorResponseSchema.safeParse({
        error: {
          code: 'INTERNAL_ERROR',
        },
      }).success,
    ).toBe(false);
  });

  it.each(['', '   ', 'A'.repeat(513), null, 123])('rejects invalid error messages', (message) => {
    expect(ErrorMessageSchema.safeParse(message).success).toBe(false);
  });

  it('accepts messages at the maximum length', () => {
    expect(ErrorMessageSchema.safeParse('A'.repeat(512)).success).toBe(true);
  });
});

describe('Existing backend error compatibility', () => {
  it.each([
    'RATE_LIMIT_EXCEEDED',
    'INTERNAL_SERVER_ERROR',
    'ORIGIN_NOT_ALLOWED',
    'NOT_FOUND',
    'REQUEST_ERROR',
    'UNAUTHENTICATED',
    'FORBIDDEN',
    'VALIDATION_ERROR',
  ])('accepts existing backend code %s', (code) => {
    expect(
      ApiErrorResponseSchema.safeParse({
        error: {
          code,
          message: 'Safe client-facing message',
        },
      }).success,
    ).toBe(true);
  });
});
