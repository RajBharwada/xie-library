import { describe, expect, it } from 'vitest';

import {
  AnalyticsCountSchema,
  AnalyticsCountBreakdownSchema,
  AnalyticsHourSchema,
  DurationMinutesSchema,
} from '../../src/analytics/common.js';

describe('Analytics count validation', () => {
  it.each([0, 1, 1000000, Number.MAX_SAFE_INTEGER])('accepts count %s', (value) => {
    expect(AnalyticsCountSchema.safeParse(value).success).toBe(true);
  });

  it.each([-1, 1.5, '100', null, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid count %s',
    (value) => {
      expect(AnalyticsCountSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('Analytics count breakdown', () => {
  const valid = {
    totalVisits: 100,
    uniqueVisitors: 75,
    studentVisits: 80,
    facultyVisits: 20,
  };

  it('accepts a consistent breakdown', () => {
    expect(AnalyticsCountBreakdownSchema.parse(valid)).toEqual(valid);
  });

  it('accepts an empty breakdown', () => {
    expect(
      AnalyticsCountBreakdownSchema.safeParse({
        totalVisits: 0,
        uniqueVisitors: 0,
        studentVisits: 0,
        facultyVisits: 0,
      }).success,
    ).toBe(true);
  });

  it.each([
    { totalVisits: 101 },
    { uniqueVisitors: 101 },
    { uniqueVisitors: 0 },
    { studentVisits: 81 },
    { facultyVisits: 21 },
    { studentVisits: -1 },
    { uniqueVisitors: 1.5 },
    { extra: true },
  ])('rejects invalid breakdown %j', (overrides) => {
    expect(
      AnalyticsCountBreakdownSchema.safeParse({
        ...valid,
        ...overrides,
      }).success,
    ).toBe(false);
  });
});

describe('Analytics hours', () => {
  it.each([0, 12, 23])('accepts hour %s', (hour) => {
    expect(AnalyticsHourSchema.safeParse(hour).success).toBe(true);
  });

  it.each([-1, 24, 1.5, '12'])('rejects hour %s', (hour) => {
    expect(AnalyticsHourSchema.safeParse(hour).success).toBe(false);
  });
});

describe('Duration values', () => {
  it.each([0, 0.5, 72.25, 180])('accepts duration %s', (value) => {
    expect(DurationMinutesSchema.safeParse(value).success).toBe(true);
  });

  it.each([-1, Infinity, NaN, '60', null])('rejects duration %s', (value) => {
    expect(DurationMinutesSchema.safeParse(value).success).toBe(false);
  });
});
