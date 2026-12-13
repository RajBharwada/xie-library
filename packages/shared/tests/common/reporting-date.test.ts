import { describe, expect, it } from 'vitest';

import {
  CalendarDateSchema,
  REPORTING_TIMEZONE,
  getReportingDate,
  tryGetReportingDate,
} from '../../src/common/dates.js';

describe('Reporting timezone configuration', () => {
  it('uses the canonical library reporting timezone', () => {
    expect(REPORTING_TIMEZONE).toBe('Asia/Kolkata');
  });
});

describe('Reporting calendar date conversion', () => {
  const cases = [
    ['2026-12-12T00:00:00Z', '2026-12-12'],
    ['2026-12-12T12:00:00Z', '2026-12-12'],
    ['2026-12-12T18:29:59Z', '2026-12-12'],
    ['2026-12-12T18:29:59.999Z', '2026-12-12'],
    ['2026-12-12T18:30:00Z', '2026-12-13'],
    ['2026-12-12T18:30:00.001Z', '2026-12-13'],
    ['2026-12-12T23:59:59Z', '2026-12-13'],
    ['2026-01-31T18:30:00Z', '2026-02-01'],
    ['2026-02-28T18:30:00Z', '2026-03-01'],
    ['2024-02-28T18:30:00Z', '2024-02-29'],
    ['2024-02-29T18:30:00Z', '2024-03-01'],
    ['2026-12-31T18:30:00Z', '2027-01-01'],
    ['2000-02-28T18:30:00Z', '2000-02-29'],
    ['2026-03-08T18:30:00Z', '2026-03-09'],
    ['2026-11-01T18:30:00Z', '2026-11-02'],
    ['0001-01-01T12:00:00Z', '0001-01-01'],
    ['0000-01-01T12:00:00Z', '0000-01-01'],
  ] as const;

  it.each(cases)('converts %s into reporting date %s', (timestamp, expected) => {
    expect(getReportingDate(timestamp)).toBe(expected);

    expect(tryGetReportingDate(timestamp)).toBe(expected);

    expect(CalendarDateSchema.safeParse(expected).success).toBe(true);
  });

  it('rejects a reporting date beyond the supported year range', () => {
    const timestamp = '9999-12-31T23:59:59Z';

    expect(() => getReportingDate(timestamp)).toThrow(RangeError);

    expect(tryGetReportingDate(timestamp)).toBeNull();
  });

  it('preserves the last supported reporting date', () => {
    expect(getReportingDate('9999-12-31T12:00:00Z')).toBe('9999-12-31');
  });
});

describe('Invalid reporting timestamps', () => {
  const invalidTimestamps = [
    '',
    'invalid',
    '2026-12-12',
    '2026-12-12T12:00:00',
    '2026-12-12T12:00:00+05:30',
    '2026-12-12T12:00:00+00:00',
    '2026-02-30T12:00:00Z',
    '2026-13-01T12:00:00Z',
    '2026-12-12T25:00:00Z',
    '2026-12-12T12:60:00Z',
    ' 2026-12-12T12:00:00Z ',
  ];

  it.each(invalidTimestamps)('rejects invalid timestamp %s', (timestamp) => {
    expect(() => getReportingDate(timestamp)).toThrow();

    expect(() => tryGetReportingDate(timestamp)).not.toThrow();

    expect(tryGetReportingDate(timestamp)).toBeNull();
  });

  it.each(
    [
      null,
      undefined,
      0,
      1797098400000,
      NaN,
      Infinity,
      true,
      {},
      [],
      new Date('2026-12-12T12:00:00Z'),
    ].map((value) => ({ value })),
  )('safely rejects non-string input $value', ({ value: input }) => {
    expect(() => tryGetReportingDate(input)).not.toThrow();

    expect(tryGetReportingDate(input)).toBeNull();
  });

  it('continues accepting valid timestamps after invalid input', () => {
    expect(tryGetReportingDate('invalid')).toBeNull();

    expect(tryGetReportingDate('2026-12-12T18:30:00Z')).toBe('2026-12-13');
  });
});
