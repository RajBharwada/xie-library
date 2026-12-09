import { describe, expect, it } from 'vitest';

import { HealthResponseSchema } from '../src/index.js';

describe('HealthResponseSchema', () => {
  it('accepts a valid health response', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'ok',
      service: 'xie-library-api',
      timestamp: '2026-12-09T09:30:00.000Z',
    });

    expect(result.success).toBe(true);
  });

  it('rejects an invalid status', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'failed',
      service: 'xie-library-api',
      timestamp: '2026-12-09T09:30:00.000Z',
    });

    expect(result.success).toBe(false);
  });

  it('rejects an invalid timestamp', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'ok',
      service: 'xie-library-api',
      timestamp: 'invalid-date',
    });

    expect(result.success).toBe(false);
  });

  it('rejects an empty service name', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'ok',
      service: '',
      timestamp: '2026-12-09T09:30:00.000Z',
    });

    expect(result.success).toBe(false);
  });
});
