import { describe, expect, it } from 'vitest';

import {
  CalendarDateSchema,
  inclusiveCalendarDays,
  ClockTimeSchema,
  DateRangeSchema,
  REPORTING_TIMEZONE,
  UtcTimestampSchema,
} from '../../src/common/dates.js';

describe('Shared date contracts', () => {
  it('uses IST for reporting', () => {
    expect(REPORTING_TIMEZONE).toBe('Asia/Kolkata');
  });

  it.each(['2026-12-12T04:30:00Z', '2026-12-12T04:30:00.000Z', '2026-12-12T04:30:00.123456Z'])(
    'accepts UTC timestamp %s',
    (value) => {
      expect(UtcTimestampSchema.safeParse(value).success).toBe(true);
    },
  );

  it.each([
    '2026-12-12',
    '2026-12-12T10:00:00+05:30',
    '2026-12-12T10:00:00',
    '2026-02-30T10:00:00Z',
    'invalid',
    123,
    null,
  ])('rejects invalid UTC timestamp %s', (value) => {
    expect(UtcTimestampSchema.safeParse(value).success).toBe(false);
  });

  it.each(['2026-12-12', '2024-02-29', '2026-01-01'])('accepts calendar date %s', (value) => {
    expect(CalendarDateSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    '2026-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-1-1',
    '12/12/2026',
    '2026-12-12T00:00:00Z',
  ])('rejects invalid calendar date %s', (value) => {
    expect(CalendarDateSchema.safeParse(value).success).toBe(false);
  });

  it.each(['00:00', '09:00', '16:30', '23:59'])('accepts clock time %s', (value) => {
    expect(ClockTimeSchema.safeParse(value).success).toBe(true);
  });

  it.each(['24:00', '16:60', '9:00', '16:30:00', '4:30 PM'])(
    'rejects invalid clock time %s',
    (value) => {
      expect(ClockTimeSchema.safeParse(value).success).toBe(false);
    },
  );

  it('accepts a single-day range', () => {
    expect(
      DateRangeSchema.safeParse({
        from: '2026-12-12',
        to: '2026-12-12',
      }).success,
    ).toBe(true);
  });

  it('accepts an ordered date range', () => {
    expect(
      DateRangeSchema.safeParse({
        from: '2026-01-01',
        to: '2026-12-31',
      }).success,
    ).toBe(true);
  });

  it('rejects a reversed date range', () => {
    expect(
      DateRangeSchema.safeParse({
        from: '2026-12-31',
        to: '2026-01-01',
      }).success,
    ).toBe(false);
  });

  it('rejects unknown date range fields', () => {
    expect(
      DateRangeSchema.safeParse({
        from: '2026-12-12',
        to: '2026-12-12',
        timezone: 'UTC',
      }).success,
    ).toBe(false);
  });
});

describe('Inclusive calendar-day arithmetic', () => {
  it.each([
    ['2026-12-12', '2026-12-12', 1],
    ['2026-12-01', '2026-12-12', 12],
    ['2026-12-31', '2027-01-01', 2],
    ['2026-01-31', '2026-02-01', 2],
    ['2026-02-28', '2026-03-01', 2],
    ['2028-02-28', '2028-03-01', 3],
    ['2026-01-01', '2026-12-31', 365],
    ['2028-01-01', '2028-12-31', 366],
    ['2028-01-01', '2029-01-01', 367],
    ['2026-03-07', '2026-03-09', 3],
    ['2026-10-31', '2026-11-02', 3],
    ['1900-02-28', '1900-03-01', 2],
    ['2000-02-28', '2000-03-01', 3],
    ['0099-12-31', '0100-01-01', 2],
  ])('counts %s through %s as %i days', (from, to, expected) => {
    expect(inclusiveCalendarDays(from, to)).toBe(expected);
  });

  it.each([
    ['2026-12-31', '2026-01-01'],
    ['2026-02-30', '2026-03-01'],
    ['invalid', '2026-12-12'],
    ['2026-12-12', 'invalid'],
    ['2026-1-1', '2026-12-12'],
  ])('rejects invalid calendar arithmetic inputs %s and %s', (from, to) => {
    expect(() => inclusiveCalendarDays(from, to)).toThrow();
  });

  it('does not impose reporting limits on the general date range schema', () => {
    expect(
      DateRangeSchema.safeParse({
        from: '2020-01-01',
        to: '2026-12-31',
      }).success,
    ).toBe(true);
  });
});
