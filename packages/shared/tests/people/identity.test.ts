import { describe, expect, it } from 'vitest';

import {
  PeopleSearchExchangeSchema,
  PeopleSearchResponseSchema,
  PersonProfileExchangeSchema,
  PersonProfileResponseSchema,
} from '../../src/people/contracts.js';

const student = {
  xieId: 'XIE0001',
  fullName: 'Synthetic Student',
  personType: 'student',
  department: 'Computer Engineering',
  year: 2,
  division: 'A',
  isActive: true,
};

const faculty = {
  ...student,
  xieId: 'FAC0001',
  fullName: 'Synthetic Faculty',
  personType: 'faculty',
  year: null,
  division: null,
};

function search(people: readonly unknown[], limit: unknown = 50) {
  return {
    query: { q: 'Synthetic', limit },
    response: { people, nextCursor: null },
  };
}

function profile(
  xieId: unknown = student.xieId,
  person: unknown = { ...student, designation: null },
) {
  return {
    params: { xieId },
    response: { person },
  };
}

describe('People search identity uniqueness', () => {
  it('accepts distinct student and faculty identifiers', () => {
    expect(PeopleSearchExchangeSchema.safeParse(search([student, faculty])).success).toBe(true);
  });

  it('accepts an empty result', () => {
    expect(PeopleSearchExchangeSchema.safeParse(search([])).success).toBe(true);
  });

  it('accepts different identifiers with identical names', () => {
    expect(
      PeopleSearchExchangeSchema.safeParse(search([student, { ...student, xieId: 'XIE0002' }]))
        .success,
    ).toBe(true);
  });

  it('accepts case-distinct identifiers', () => {
    expect(
      PeopleSearchExchangeSchema.safeParse(search([student, { ...student, xieId: 'xie0001' }]))
        .success,
    ).toBe(true);
  });

  it.each([
    [student, student],
    [student, { ...student, xieId: ' XIE0001 ' }],
    [student, { ...faculty, xieId: student.xieId }],
    [student, { ...student, isActive: false }],
    [student, { ...student, fullName: 'Different Name' }],
  ])('rejects duplicate normalized identities', (first, second) => {
    const result = PeopleSearchExchangeSchema.safeParse(search([first, second]));

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          code: 'custom',
          path: ['response', 'people', 1, 'xieId'],
          message: 'Duplicate person identifier',
        }),
      );
    }
  });

  it('detects nonadjacent duplicates', () => {
    const result = PeopleSearchExchangeSchema.safeParse(search([student, faculty, student]));

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ['response', 'people', 2, 'xieId'],
          message: 'Duplicate person identifier',
        }),
      );
    }
  });

  it('reports every repeated identifier after its first occurrence', () => {
    const result = PeopleSearchExchangeSchema.safeParse(search([student, student, student]));

    expect(result.success).toBe(false);

    if (!result.success) {
      const duplicates = result.error.issues.filter(
        (issue) => issue.message === 'Duplicate person identifier',
      );

      expect(duplicates.map((issue) => issue.path)).toEqual([
        ['response', 'people', 1, 'xieId'],
        ['response', 'people', 2, 'xieId'],
      ]);
    }
  });

  it('preserves pagination validation independently of uniqueness', () => {
    const result = PeopleSearchExchangeSchema.safeParse(search([student, faculty], 1));

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ['response', 'people'],
          message: 'Response record count must not exceed the requested limit',
        }),
      );
    }
  });

  it('preserves the standalone structural response schema', () => {
    expect(
      PeopleSearchResponseSchema.safeParse({
        people: [student, student],
        nextCursor: null,
      }).success,
    ).toBe(true);
  });

  it('does not impose an undocumented search matching algorithm', () => {
    expect(
      PeopleSearchExchangeSchema.safeParse({
        query: { q: 'Unrelated search text' },
        response: { people: [student], nextCursor: null },
      }).success,
    ).toBe(true);
  });

  it.each([undefined, '', ' ', null, 123, {}, []].map((value) => ({ value })))(
    'safely rejects malformed identifiers: $value',
    ({ value: xieId }) => {
      const input = search([{ ...student, xieId }]);

      expect(() => PeopleSearchExchangeSchema.safeParse(input)).not.toThrow();

      expect(PeopleSearchExchangeSchema.safeParse(input).success).toBe(false);
    },
  );

  it('does not mutate the original search exchange', () => {
    const input = search([{ ...student, xieId: ' XIE0001 ' }, faculty]);

    const original = structuredClone(input);
    const parsed = PeopleSearchExchangeSchema.parse(input);

    expect(input).toEqual(original);
    expect(parsed.response.people[0]?.xieId).toBe('XIE0001');
  });
});

describe('Person profile identity validation', () => {
  it('accepts the requested student profile', () => {
    expect(PersonProfileExchangeSchema.safeParse(profile()).success).toBe(true);
  });

  it('accepts the requested faculty profile', () => {
    expect(
      PersonProfileExchangeSchema.safeParse(
        profile(faculty.xieId, {
          ...faculty,
          designation: 'Professor',
        }),
      ).success,
    ).toBe(true);
  });

  it('normalizes whitespace in both identifiers', () => {
    const parsed = PersonProfileExchangeSchema.parse(
      profile(' XIE0001 ', {
        ...student,
        xieId: ' XIE0001 ',
        designation: null,
      }),
    );

    expect(parsed.params.xieId).toBe('XIE0001');
    expect(parsed.response.person.xieId).toBe('XIE0001');
  });

  it('accepts an inactive person with the correct identity', () => {
    expect(
      PersonProfileExchangeSchema.safeParse(
        profile(student.xieId, {
          ...student,
          designation: null,
          isActive: false,
        }),
      ).success,
    ).toBe(true);
  });

  it.each(['XIE0002', 'FAC0001', 'xie0001'])(
    'rejects a mismatching requested identifier: %s',
    (xieId) => {
      const result = PersonProfileExchangeSchema.safeParse(profile(xieId));

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.issues).toContainEqual(
          expect.objectContaining({
            code: 'custom',
            path: ['response', 'person', 'xieId'],
            message: 'Person profile does not match the requested identifier',
          }),
        );
      }
    },
  );

  it.each([undefined, '', ' ', null, 123, {}, [], 'X'.repeat(129)].map((value) => ({ value })))(
    'safely rejects invalid route identifiers: $value',
    ({ value: xieId }) => {
      const input = { ...profile(), params: { xieId } };

      expect(() => PersonProfileExchangeSchema.safeParse(input)).not.toThrow();
      expect(PersonProfileExchangeSchema.safeParse(input).success).toBe(false);
    },
  );

  it('rejects missing route parameters', () => {
    expect(
      PersonProfileExchangeSchema.safeParse({
        response: profile().response,
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected route parameters', () => {
    expect(
      PersonProfileExchangeSchema.safeParse({
        ...profile(),
        params: { xieId: student.xieId, role: 'admin' },
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected exchange properties', () => {
    expect(
      PersonProfileExchangeSchema.safeParse({
        ...profile(),
        unexpected: true,
      }).success,
    ).toBe(false);
  });

  it('rejects sensitive profile properties', () => {
    expect(
      PersonProfileExchangeSchema.safeParse(
        profile(student.xieId, {
          ...student,
          designation: null,
          password: 'synthetic-secret',
        }),
      ).success,
    ).toBe(false);
  });

  it('safely rejects malformed profile records', () => {
    expect(() => PersonProfileExchangeSchema.safeParse(profile(student.xieId, {}))).not.toThrow();

    expect(PersonProfileExchangeSchema.safeParse(profile(student.xieId, {})).success).toBe(false);
  });

  it('preserves standalone profile response compatibility', () => {
    expect(PersonProfileResponseSchema.safeParse(profile().response).success).toBe(true);
  });

  it('does not mutate the original profile exchange', () => {
    const input = profile(' XIE0001 ');
    const original = structuredClone(input);

    PersonProfileExchangeSchema.parse(input);

    expect(input).toEqual(original);
  });

  it('continues accepting valid data after malformed input', () => {
    expect(PersonProfileExchangeSchema.safeParse(null).success).toBe(false);
    expect(PersonProfileExchangeSchema.safeParse(profile()).success).toBe(true);
  });
});
