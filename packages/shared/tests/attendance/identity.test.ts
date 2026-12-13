import { describe, expect, it } from 'vitest';

import {
  PersonVisitsExchangeSchema,
  VisitsExchangeSchema,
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

const secondVisit = {
  ...studentVisit,
  id: '9007199254740994',
  entryAt: '2026-12-12T06:30:00.000Z',
};

const facultyVisit = {
  ...studentVisit,
  id: '9007199254740995',
  xieId: 'FAC0001',
  fullName: 'Synthetic Faculty',
  personType: 'faculty',
  year: null,
  division: null,
};

function exchange(
  xieId: unknown = studentVisit.xieId,
  visits: readonly unknown[] = [studentVisit],
  query: Record<string, unknown> = {},
  nextCursor: string | null = null,
) {
  return {
    params: { xieId },
    query: {
      from: '2026-12-12',
      to: '2026-12-12',
      ...query,
    },
    response: { visits, nextCursor },
  };
}

function expectIssue(input: unknown, path: (string | number)[], message: string): void {
  const result = PersonVisitsExchangeSchema.safeParse(input);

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

describe('Person-specific attendance identity', () => {
  it('accepts a visit belonging to the requested student', () => {
    expect(PersonVisitsExchangeSchema.safeParse(exchange()).success).toBe(true);
  });

  it('accepts a visit belonging to the requested faculty member', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse(exchange(facultyVisit.xieId, [facultyVisit])).success,
    ).toBe(true);
  });

  it('accepts multiple unique visits by the requested person', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse(
        exchange(studentVisit.xieId, [studentVisit, secondVisit]),
      ).success,
    ).toBe(true);
  });

  it('accepts an empty terminal page', () => {
    expect(PersonVisitsExchangeSchema.safeParse(exchange(studentVisit.xieId, [])).success).toBe(
      true,
    );
  });

  it('accepts an empty continuation page', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse(exchange(studentVisit.xieId, [], {}, 'next-page'))
        .success,
    ).toBe(true);
  });

  it('accepts a partial continuation page', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse(
        exchange(studentVisit.xieId, [studentVisit], { limit: 25 }, 'next-page'),
      ).success,
    ).toBe(true);
  });

  it('normalizes route and response identifiers', () => {
    const parsed = PersonVisitsExchangeSchema.parse(
      exchange(' XIE0001 ', [{ ...studentVisit, xieId: ' XIE0001 ' }]),
    );

    expect(parsed.params.xieId).toBe('XIE0001');
    expect(parsed.response.visits[0]?.xieId).toBe('XIE0001');
  });

  it.each(['XIE0002', 'FAC0001', 'xie0001'])(
    'rejects a visit for a different requested identifier: %s',
    (xieId) => {
      expectIssue(
        exchange(xieId),
        ['response', 'visits', 0, 'xieId'],
        'Visit does not belong to the requested person',
      );
    },
  );

  it('rejects a mixed-person response', () => {
    expectIssue(
      exchange(studentVisit.xieId, [studentVisit, facultyVisit]),
      ['response', 'visits', 1, 'xieId'],
      'Visit does not belong to the requested person',
    );
  });

  it('reports every mismatching visit', () => {
    const result = PersonVisitsExchangeSchema.safeParse(
      exchange(studentVisit.xieId, [facultyVisit, { ...secondVisit, xieId: 'XIE0002' }]),
    );

    expect(result.success).toBe(false);

    if (!result.success) {
      const mismatches = result.error.issues.filter(
        (issue) => issue.message === 'Visit does not belong to the requested person',
      );

      expect(mismatches.map((issue) => issue.path)).toEqual([
        ['response', 'visits', 0, 'xieId'],
        ['response', 'visits', 1, 'xieId'],
      ]);
    }
  });

  it('accepts historical department and academic-year differences', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse(
        exchange(studentVisit.xieId, [
          studentVisit,
          {
            ...secondVisit,
            department: 'Mechanical Engineering',
            year: 1,
            division: 'B',
          },
        ]),
      ).success,
    ).toBe(true);
  });

  it('accepts historical name differences for the same identifier', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse(
        exchange(studentVisit.xieId, [studentVisit, { ...secondVisit, fullName: 'Previous Name' }]),
      ).success,
    ).toBe(true);
  });
});

describe('Person-specific inherited attendance validation', () => {
  it('preserves pagination limits', () => {
    expectIssue(
      exchange(studentVisit.xieId, [studentVisit, secondVisit], { limit: 1 }),
      ['response', 'visits'],
      'Response record count must not exceed the requested limit',
    );
  });

  it('preserves duplicate visit detection', () => {
    expectIssue(
      exchange(studentVisit.xieId, [studentVisit, studentVisit]),
      ['response', 'visits', 1, 'id'],
      'Duplicate visit identifier',
    );
  });

  it('preserves reporting date validation', () => {
    expectIssue(
      exchange(studentVisit.xieId, [{ ...studentVisit, entryAt: '2026-12-12T18:30:00.000Z' }]),
      ['response', 'visits', 0, 'entryAt'],
      'Visit falls outside the requested reporting range',
    );
  });

  it.each([
    ['personType', 'faculty'],
    ['department', 'Mechanical Engineering'],
    ['year', 3],
    ['division', 'B'],
    ['mode', 'entry_exit'],
  ] as const)('preserves the %s reporting filter', (field, value) => {
    expectIssue(
      exchange(studentVisit.xieId, [studentVisit], { [field]: value }),
      ['response', 'visits', 0, field],
      `Visit does not match the requested ${field} filter`,
    );
  });

  it('accepts all matching reporting filters', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse(
        exchange(studentVisit.xieId, [studentVisit], {
          personType: 'student',
          department: 'Computer Engineering',
          year: '2',
          division: 'A',
          mode: 'entry_only',
          limit: '25',
        }),
      ).success,
    ).toBe(true);
  });

  it('reports identity and reporting filter mismatches together', () => {
    const result = PersonVisitsExchangeSchema.safeParse(
      exchange(studentVisit.xieId, [facultyVisit], {
        personType: 'student',
      }),
    );

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ['response', 'visits', 0, 'personType'],
        }),
      );

      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ['response', 'visits', 0, 'xieId'],
        }),
      );
    }
  });

  it('preserves visit structural validation', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse(
        exchange(studentVisit.xieId, [
          {
            ...studentVisit,
            exitAt: '2026-12-12T05:30:00.000Z',
          },
        ]),
      ).success,
    ).toBe(false);
  });

  it('preserves general attendance across multiple people', () => {
    const input = exchange(studentVisit.xieId, [studentVisit, facultyVisit]);

    expect(
      VisitsExchangeSchema.safeParse({
        query: input.query,
        response: input.response,
      }).success,
    ).toBe(true);
  });

  it('does not allow route parameters on the general exchange', () => {
    expect(VisitsExchangeSchema.safeParse(exchange()).success).toBe(false);
  });
});

describe('Person-specific attendance malformed input', () => {
  it.each([undefined, '', ' ', null, 123, {}, [], 'X'.repeat(129)].map((value) => ({ value })))(
    'safely rejects malformed route identifiers: $value',
    ({ value: xieId }) => {
      const input = { ...exchange(), params: { xieId } };

      expect(() => PersonVisitsExchangeSchema.safeParse(input)).not.toThrow();
      expect(PersonVisitsExchangeSchema.safeParse(input).success).toBe(false);
    },
  );

  it.each([undefined, null, 123, {}, [], '', ' '].map((value) => ({ value })))(
    'safely rejects malformed visit identifiers: $value',
    ({ value: xieId }) => {
      const input = exchange(studentVisit.xieId, [{ ...studentVisit, xieId }]);

      expect(() => PersonVisitsExchangeSchema.safeParse(input)).not.toThrow();
      expect(PersonVisitsExchangeSchema.safeParse(input).success).toBe(false);
    },
  );

  it('rejects missing route parameters', () => {
    const input = exchange();

    expect(
      PersonVisitsExchangeSchema.safeParse({
        query: input.query,
        response: input.response,
      }).success,
    ).toBe(false);
  });

  it('rejects additional route parameters', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse({
        ...exchange(),
        params: { xieId: studentVisit.xieId, unexpected: true },
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected exchange properties', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse({
        ...exchange(),
        unexpected: true,
      }).success,
    ).toBe(false);
  });

  it('safely rejects malformed timestamps', () => {
    const input = exchange(studentVisit.xieId, [{ ...studentVisit, entryAt: 'invalid' }]);

    expect(() => PersonVisitsExchangeSchema.safeParse(input)).not.toThrow();
    expect(PersonVisitsExchangeSchema.safeParse(input).success).toBe(false);
  });

  it('safely rejects simultaneous malformed fields', () => {
    const input = exchange(null, [{ ...studentVisit, entryAt: 'invalid', xieId: null }], {
      from: 'invalid',
      limit: -1,
    });

    expect(() => PersonVisitsExchangeSchema.safeParse(input)).not.toThrow();
    expect(PersonVisitsExchangeSchema.safeParse(input).success).toBe(false);
  });

  it('does not mutate the original exchange', () => {
    const input = exchange(' XIE0001 ', [studentVisit], { limit: '25' });
    const original = structuredClone(input);

    const parsed = PersonVisitsExchangeSchema.parse(input);

    expect(input).toEqual(original);
    expect(parsed.params.xieId).toBe('XIE0001');
    expect(parsed.query.limit).toBe(25);
  });

  it('continues accepting valid data after malformed input', () => {
    expect(PersonVisitsExchangeSchema.safeParse(null).success).toBe(false);
    expect(PersonVisitsExchangeSchema.safeParse(exchange()).success).toBe(true);
  });
});
