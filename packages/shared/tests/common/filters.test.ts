import { describe, expect, it } from 'vitest';

import { MAX_REPORTING_RANGE_DAYS, ReportingFiltersSchema } from '../../src/common/filters.js';

describe('Shared reporting filters', () => {
  const range = {
    from: '2026-12-01',
    to: '2026-12-12',
  };

  it('accepts an unfiltered reporting range', () => {
    expect(ReportingFiltersSchema.parse(range)).toEqual(range);
  });

  it('accepts all supported student filters', () => {
    expect(
      ReportingFiltersSchema.parse({
        ...range,
        personType: 'student',
        department: ' Computer Engineering ',
        year: '2',
        division: ' A ',
        mode: 'entry_exit',
      }),
    ).toEqual({
      ...range,
      personType: 'student',
      department: 'Computer Engineering',
      year: 2,
      division: 'A',
      mode: 'entry_exit',
    });
  });

  it('accepts faculty without academic filters', () => {
    expect(
      ReportingFiltersSchema.safeParse({
        ...range,
        personType: 'faculty',
      }).success,
    ).toBe(true);
  });

  it('accepts academic filters without explicit person type', () => {
    expect(
      ReportingFiltersSchema.safeParse({
        ...range,
        year: '3',
        division: 'B',
      }).success,
    ).toBe(true);
  });

  it.each([
    { personType: 'faculty', year: '2' },
    { personType: 'faculty', division: 'A' },
    { personType: 'all' },
    { personType: 'Student' },
    { year: '0' },
    { year: '5' },
    { year: '02' },
    { year: '2.0' },
    { department: '' },
    { department: 'A'.repeat(129) },
    { division: '   ' },
    { division: 'A'.repeat(65) },
    { mode: 'ENTRY_ONLY' },
    { mode: 'all' },
    { timezone: 'UTC' },
    { to: '2026-11-30' },
    { from: 'invalid' },
    { to: null },
  ])('rejects invalid reporting filters %j', (overrides) => {
    expect(
      ReportingFiltersSchema.safeParse({
        ...range,
        ...overrides,
      }).success,
    ).toBe(false);
  });

  describe('Inherited department and division constraints', () => {
    it('accepts maximum-length department and division filters', () => {
      const department = 'A'.repeat(128);
      const division = 'B'.repeat(32);

      expect(
        ReportingFiltersSchema.parse({
          ...range,
          department,
          division,
        }),
      ).toEqual({
        ...range,
        department,
        division,
      });
    });

    it('normalizes maximum-length reporting filters', () => {
      const department = 'A'.repeat(128);
      const division = 'B'.repeat(32);

      expect(
        ReportingFiltersSchema.parse({
          ...range,
          department: `  ${department}  `,
          division: `  ${division}  `,
        }),
      ).toEqual({
        ...range,
        department,
        division,
      });
    });

    it.each([33, 64])('rejects division filter length %i', (length) => {
      expect(
        ReportingFiltersSchema.safeParse({
          ...range,
          division: 'A'.repeat(length),
        }).success,
      ).toBe(false);
    });

    it.each([{ department: null }, { department: 123 }, { division: null }, { division: 123 }])(
      'rejects invalid filter value %j',
      (overrides) => {
        expect(
          ReportingFiltersSchema.safeParse({
            ...range,
            ...overrides,
          }).success,
        ).toBe(false);
      },
    );
  });

  it('rejects missing reporting dates', () => {
    expect(
      ReportingFiltersSchema.safeParse({
        personType: 'student',
      }).success,
    ).toBe(false);
  });
});

describe('Maximum reporting date range', () => {
  it('defines a maximum of 366 inclusive calendar days', () => {
    expect(MAX_REPORTING_RANGE_DAYS).toBe(366);
  });

  it.each([
    ['2026-12-12', '2026-12-12'],
    ['2026-01-01', '2026-12-31'],
    ['2026-01-01', '2027-01-01'],
    ['2028-01-01', '2028-12-31'],
    ['2028-02-28', '2028-03-01'],
    ['2026-12-31', '2027-01-01'],
  ])('accepts reporting range %s through %s', (from, to) => {
    expect(ReportingFiltersSchema.safeParse({ from, to }).success).toBe(true);
  });

  it.each([
    ['2028-01-01', '2029-01-01'],
    ['2026-01-01', '2027-01-02'],
    ['2020-01-01', '2026-12-31'],
  ])('rejects oversized reporting range %s through %s', (from, to) => {
    const result = ReportingFiltersSchema.safeParse({ from, to });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'custom',
            path: ['to'],
            message: 'Reporting range must not exceed 366 calendar days',
          }),
        ]),
      );
    }
  });

  it.each([
    { from: '2026-02-30', to: '2026-03-01' },
    { from: 'invalid', to: '2026-12-12' },
    { from: '2026-12-12', to: 'invalid' },
    { from: '2026-12-31', to: '2026-01-01' },
  ])('returns validation failures without throwing for %j', (range) => {
    expect(() => ReportingFiltersSchema.safeParse(range)).not.toThrow();
    expect(ReportingFiltersSchema.safeParse(range).success).toBe(false);
  });

  it('accepts a maximum-length range with valid student filters', () => {
    expect(
      ReportingFiltersSchema.safeParse({
        from: '2028-01-01',
        to: '2028-12-31',
        personType: 'student',
        department: 'Computer Engineering',
        year: '2',
        division: 'A',
        mode: 'entry_exit',
      }).success,
    ).toBe(true);
  });

  it('preserves faculty restrictions at the maximum reporting range', () => {
    expect(
      ReportingFiltersSchema.safeParse({
        from: '2028-01-01',
        to: '2028-12-31',
        personType: 'faculty',
        year: 2,
      }).success,
    ).toBe(false);
  });
});
