import { describe, expect, it } from 'vitest';

import {
  VisitsExchangeSchema,
  PersonVisitsExchangeSchema,
  VisitsResponseSchema,
} from '../../src/attendance/contracts.js';

const studentVisit = {
  id: '9007199254740993',
  xieId: 'XIE0001',
  fullName: 'Synthetic Student',
  personType: 'student',
  department: 'Computer Engineering',
  year: 2,
  division: 'A',
  entryAt: '2026-12-12T04:30:00.000Z',
  exitAt: null,
  source: 'scan',
  mode: 'entry_only',
  autoClosed: false,
};

const facultyVisit = {
  ...studentVisit,
  id: '9007199254740994',
  xieId: 'XIE0002',
  fullName: 'Synthetic Faculty',
  personType: 'faculty',
  year: null,
  division: null,
};

const range = {
  from: '2026-12-12',
  to: '2026-12-12',
};

function exchange(
  query: Record<string, unknown> = {},
  visits: readonly unknown[] = [studentVisit],
  nextCursor: string | null = null,
) {
  return {
    query: { ...range, ...query },
    response: { visits, nextCursor },
  };
}

function expectIssue(input: unknown, path: (string | number)[], message: string): void {
  const result = VisitsExchangeSchema.safeParse(input);

  expect(result.success).toBe(false);

  if (!result.success) {
    expect(result.error.issues).toContainEqual(
      expect.objectContaining({
        code: 'custom',
        path,
        message,
      }),
    );
  }
}

describe('Contextual attendance reporting dates', () => {
  it.each([
    '2026-12-11T18:30:00.000Z',
    '2026-12-11T18:30:00.001Z',
    '2026-12-12T00:00:00.000Z',
    '2026-12-12T04:30:00.000Z',
    '2026-12-12T18:29:59.999Z',
  ])('accepts entry inside the reporting date: %s', (entryAt) => {
    expect(
      VisitsExchangeSchema.safeParse(exchange({}, [{ ...studentVisit, entryAt }])).success,
    ).toBe(true);
  });

  it.each([
    '2026-12-11T18:29:59.999Z',
    '2026-12-11T00:00:00.000Z',
    '2026-12-12T18:30:00.000Z',
    '2026-12-12T18:30:00.001Z',
    '2026-12-13T00:00:00.000Z',
  ])('rejects entry outside the reporting date: %s', (entryAt) => {
    expectIssue(
      exchange({}, [{ ...studentVisit, entryAt }]),
      ['response', 'visits', 0, 'entryAt'],
      'Visit falls outside the requested reporting range',
    );
  });

  it('accepts both inclusive boundaries of a multi-day range', () => {
    const input = exchange({ from: '2026-12-01', to: '2026-12-12' }, [
      {
        ...studentVisit,
        entryAt: '2026-11-30T18:30:00.000Z',
      },
      {
        ...studentVisit,
        id: '9007199254740994',
        entryAt: '2026-12-12T18:29:59.999Z',
      },
    ]);

    expect(VisitsExchangeSchema.safeParse(input).success).toBe(true);
  });

  it('handles reporting month rollover', () => {
    expect(
      VisitsExchangeSchema.safeParse(
        exchange({ from: '2027-01-01', to: '2027-01-01' }, [
          {
            ...studentVisit,
            entryAt: '2026-12-31T18:30:00.000Z',
          },
        ]),
      ).success,
    ).toBe(true);
  });

  it('handles leap-day reporting', () => {
    expect(
      VisitsExchangeSchema.safeParse(
        exchange({ from: '2028-02-29', to: '2028-02-29' }, [
          {
            ...studentVisit,
            entryAt: '2028-02-28T18:30:00.000Z',
          },
        ]),
      ).success,
    ).toBe(true);
  });

  it('accepts an exit occurring after the reporting range', () => {
    expect(
      VisitsExchangeSchema.safeParse(
        exchange({}, [
          {
            ...studentVisit,
            mode: 'entry_exit',
            exitAt: '2026-12-13T01:00:00.000Z',
          },
        ]),
      ).success,
    ).toBe(true);
  });

  it('rejects an earlier entry even when its exit is inside the range', () => {
    expectIssue(
      exchange({}, [
        {
          ...studentVisit,
          mode: 'entry_exit',
          entryAt: '2026-12-11T12:00:00.000Z',
          exitAt: '2026-12-12T04:30:00.000Z',
        },
      ]),
      ['response', 'visits', 0, 'entryAt'],
      'Visit falls outside the requested reporting range',
    );
  });

  it('rejects reporting dates outside the supported calendar range', () => {
    expectIssue(
      exchange({ from: '9999-12-31', to: '9999-12-31' }, [
        {
          ...studentVisit,
          entryAt: '9999-12-31T23:59:59.999Z',
        },
      ]),
      ['response', 'visits', 0, 'entryAt'],
      'Unable to determine visit reporting date',
    );
  });
});

describe('Contextual attendance reporting filters', () => {
  it.each([
    { personType: 'student' },
    { department: 'Computer Engineering' },
    { department: ' Computer Engineering ' },
    { year: 2 },
    { year: '2' },
    { division: 'A' },
    { division: ' A ' },
    { mode: 'entry_only' },
  ])('accepts matching filter %j', (query) => {
    expect(VisitsExchangeSchema.safeParse(exchange(query)).success).toBe(true);
  });

  it.each([
    ['personType', 'faculty'],
    ['department', 'Mechanical Engineering'],
    ['department', 'computer engineering'],
    ['year', 1],
    ['year', '3'],
    ['division', 'B'],
    ['division', 'a'],
    ['mode', 'entry_exit'],
  ] as const)('rejects mismatching %s filter: %s', (field, value) => {
    expectIssue(
      exchange({ [field]: value }),
      ['response', 'visits', 0, field],
      `Visit does not match the requested ${field} filter`,
    );
  });

  it('accepts all matching filters simultaneously', () => {
    expect(
      VisitsExchangeSchema.safeParse(
        exchange({
          personType: 'student',
          department: 'Computer Engineering',
          year: '2',
          division: 'A',
          mode: 'entry_only',
        }),
      ).success,
    ).toBe(true);
  });

  it('reports multiple independent filter mismatches', () => {
    const result = VisitsExchangeSchema.safeParse(
      exchange({
        department: 'Mechanical Engineering',
        year: 3,
        division: 'B',
        mode: 'entry_exit',
      }),
    );

    expect(result.success).toBe(false);

    if (!result.success) {
      for (const field of ['department', 'year', 'division', 'mode']) {
        expect(result.error.issues).toContainEqual(
          expect.objectContaining({
            code: 'custom',
            path: ['response', 'visits', 0, field],
          }),
        );
      }
    }
  });

  it('accepts matching faculty attendance', () => {
    expect(
      VisitsExchangeSchema.safeParse(
        exchange(
          {
            personType: 'faculty',
            department: 'Computer Engineering',
          },
          [facultyVisit],
        ),
      ).success,
    ).toBe(true);
  });

  it('rejects faculty attendance when academic year is requested', () => {
    expectIssue(
      exchange({ year: 2 }, [facultyVisit]),
      ['response', 'visits', 0, 'year'],
      'Visit does not match the requested year filter',
    );
  });

  it('rejects faculty attendance when division is requested', () => {
    expectIssue(
      exchange({ division: 'A' }, [facultyVisit]),
      ['response', 'visits', 0, 'division'],
      'Visit does not match the requested division filter',
    );
  });

  it('accepts mixed person types without a person-type filter', () => {
    expect(VisitsExchangeSchema.safeParse(exchange({}, [studentVisit, facultyVisit])).success).toBe(
      true,
    );
  });

  it('accepts an entry-exit visit when entry-exit mode is requested', () => {
    expect(
      VisitsExchangeSchema.safeParse(
        exchange({ mode: 'entry_exit' }, [{ ...studentVisit, mode: 'entry_exit' }]),
      ).success,
    ).toBe(true);
  });

  it('identifies the exact mismatching visit', () => {
    expectIssue(
      exchange({ personType: 'student' }, [studentVisit, facultyVisit]),
      ['response', 'visits', 1, 'personType'],
      'Visit does not match the requested personType filter',
    );
  });
});

describe('Contextual attendance visit identity', () => {
  it('rejects adjacent duplicate visit identifiers', () => {
    expectIssue(
      exchange({}, [studentVisit, { ...studentVisit }]),
      ['response', 'visits', 1, 'id'],
      'Duplicate visit identifier',
    );
  });

  it('rejects nonadjacent duplicate visit identifiers', () => {
    expectIssue(
      exchange({}, [studentVisit, facultyVisit, { ...studentVisit }]),
      ['response', 'visits', 2, 'id'],
      'Duplicate visit identifier',
    );
  });

  it('rejects the same visit identifier with different person information', () => {
    expectIssue(
      exchange({}, [studentVisit, { ...facultyVisit, id: studentVisit.id }]),
      ['response', 'visits', 1, 'id'],
      'Duplicate visit identifier',
    );
  });

  it('accepts multiple visits by the same person with unique identifiers', () => {
    expect(
      VisitsExchangeSchema.safeParse(
        exchange({}, [
          studentVisit,
          {
            ...studentVisit,
            id: '9007199254740994',
            entryAt: '2026-12-12T06:30:00.000Z',
          },
        ]),
      ).success,
    ).toBe(true);
  });

  it('preserves adjacent large identifiers without precision loss', () => {
    const result = VisitsExchangeSchema.parse(
      exchange({}, [studentVisit, { ...studentVisit, id: '9007199254740994' }]),
    );

    expect(result.response.visits.map((visit) => visit.id)).toEqual([
      '9007199254740993',
      '9007199254740994',
    ]);
  });

  it('accepts the maximum supported visit identifier', () => {
    expect(
      VisitsExchangeSchema.safeParse(exchange({}, [{ ...studentVisit, id: '9223372036854775807' }]))
        .success,
    ).toBe(true);
  });

  it('does not impose an undocumented record ordering requirement', () => {
    expect(VisitsExchangeSchema.safeParse(exchange({}, [facultyVisit, studentVisit])).success).toBe(
      true,
    );
  });
});

describe('Contextual attendance malformed-input robustness', () => {
  it.each(
    [
      '',
      'invalid',
      '2026-02-30T12:00:00.000Z',
      '2026-12-12T25:00:00.000Z',
      '2026-12-12T10:00:00+05:30',
      null,
      undefined,
      123,
      {},
      [],
    ].map((value) => ({ value })),
  )('safely rejects malformed entry timestamp $value', ({ value: entryAt }) => {
    expect(() =>
      VisitsExchangeSchema.safeParse(exchange({}, [{ ...studentVisit, entryAt }])),
    ).not.toThrow();

    expect(
      VisitsExchangeSchema.safeParse(exchange({}, [{ ...studentVisit, entryAt }])).success,
    ).toBe(false);
  });

  it.each([
    { from: 'invalid' },
    { to: 'invalid' },
    { from: '2026-12-13' },
    { year: 5 },
    { division: '' },
    { personType: 'faculty', year: 2 },
  ])('safely rejects malformed query %j', (query) => {
    expect(() => VisitsExchangeSchema.safeParse(exchange(query))).not.toThrow();

    expect(VisitsExchangeSchema.safeParse(exchange(query)).success).toBe(false);
  });

  it('safely rejects simultaneous malformed query and response values', () => {
    const input = exchange({ from: 'invalid', limit: -1 }, [
      { ...studentVisit, entryAt: 'invalid', id: '0' },
    ]);

    expect(() => VisitsExchangeSchema.safeParse(input)).not.toThrow();
    expect(VisitsExchangeSchema.safeParse(input).success).toBe(false);
  });

  it('continues accepting valid data after malformed input', () => {
    expect(VisitsExchangeSchema.safeParse(exchange({}, [{}])).success).toBe(false);

    expect(VisitsExchangeSchema.safeParse(exchange()).success).toBe(true);
  });
});

describe('Contextual attendance compatibility', () => {
  it('accepts an empty terminal page', () => {
    expect(VisitsExchangeSchema.safeParse(exchange({}, [])).success).toBe(true);
  });

  it('preserves empty continuation pages', () => {
    expect(VisitsExchangeSchema.safeParse(exchange({}, [], 'next-page')).success).toBe(true);
  });

  it('preserves partial continuation pages', () => {
    expect(
      VisitsExchangeSchema.safeParse(exchange({ limit: 25 }, [studentVisit], 'next-page')).success,
    ).toBe(true);
  });

  it('preserves contextual pagination limits', () => {
    expectIssue(
      exchange({ limit: 1 }, [studentVisit, facultyVisit]),
      ['response', 'visits'],
      'Response record count must not exceed the requested limit',
    );
  });

  it('preserves the standalone structural response contract', () => {
    expect(
      VisitsResponseSchema.safeParse({
        visits: [studentVisit, studentVisit],
        nextCursor: null,
      }).success,
    ).toBe(true);
  });

  it('requires route parameters for the person visits exchange', () => {
    const input = exchange({}, [studentVisit]);

    expect(VisitsExchangeSchema.safeParse(input).success).toBe(true);

    expect(PersonVisitsExchangeSchema.safeParse(input).success).toBe(false);

    expect(
      PersonVisitsExchangeSchema.safeParse({
        ...input,
        params: { xieId: studentVisit.xieId },
      }).success,
    ).toBe(true);
  });

  it('applies reporting filters through the person visits exchange', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse({
        ...exchange({ department: 'Mechanical Engineering' }),
        params: { xieId: studentVisit.xieId },
      }).success,
    ).toBe(false);
  });

  it('normalizes query values without mutating the input', () => {
    const input = exchange({
      department: ' Computer Engineering ',
      year: '2',
      division: ' A ',
      limit: '25',
    });

    const original = structuredClone(input);
    const parsed = VisitsExchangeSchema.parse(input);

    expect(input).toEqual(original);
    expect(parsed.query.department).toBe('Computer Engineering');
    expect(parsed.query.year).toBe(2);
    expect(parsed.query.division).toBe('A');
    expect(parsed.query.limit).toBe(25);
  });
});
