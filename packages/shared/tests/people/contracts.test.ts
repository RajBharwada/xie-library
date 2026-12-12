import { describe, expect, it } from 'vitest';

import {
  PeopleSearchQuerySchema,
  PeopleSearchExchangeSchema,
  PeopleSearchResponseSchema,
  PersonParamsSchema,
  PersonProfileResponseSchema,
  PersonSummarySchema,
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
  xieId: 'FAC0001',
  fullName: 'Synthetic Faculty',
  personType: 'faculty',
  department: 'Computer Engineering',
  year: null,
  division: null,
  isActive: true,
};

describe('People API contracts', () => {
  it('accepts a student', () => {
    expect(PersonSummarySchema.parse(student)).toEqual(student);
  });

  it('accepts a faculty member', () => {
    expect(PersonSummarySchema.parse(faculty)).toEqual(faculty);
  });

  it('accepts an inactive person', () => {
    expect(
      PersonSummarySchema.safeParse({
        ...student,
        isActive: false,
      }).success,
    ).toBe(true);
  });

  it.each([
    { year: null },
    { year: 0 },
    { year: 5 },
    { year: '2' },
    { division: null },
    { division: '' },
    { fullName: '   ' },
    { department: '' },
    { xieId: '' },
    { personType: 'Student' },
    { isActive: 'true' },
    { email: 'private@example.com' },
    { barcode: '123456' },
    { password: 'secret' },
  ])('rejects invalid student data %j', (overrides) => {
    expect(
      PersonSummarySchema.safeParse({
        ...student,
        ...overrides,
      }).success,
    ).toBe(false);
  });

  it.each([{ year: 2 }, { division: 'A' }, { personType: 'admin' }])(
    'rejects invalid faculty data %j',
    (overrides) => {
      expect(
        PersonSummarySchema.safeParse({
          ...faculty,
          ...overrides,
        }).success,
      ).toBe(false);
    },
  );

  it('accepts person route parameters', () => {
    expect(PersonParamsSchema.parse({ xieId: ' XIE0001 ' })).toEqual({ xieId: 'XIE0001' });
  });

  it('rejects additional route parameters', () => {
    expect(
      PersonParamsSchema.safeParse({
        xieId: 'XIE0001',
        role: 'admin',
      }).success,
    ).toBe(false);
  });

  it('accepts a search query with default pagination', () => {
    expect(PeopleSearchQuerySchema.parse({ q: ' Synthetic ' })).toEqual({
      q: 'Synthetic',
      limit: 50,
    });
  });

  it('accepts explicit pagination', () => {
    expect(
      PeopleSearchQuerySchema.parse({
        q: 'XIE',
        limit: '25',
        cursor: 'payload.signature',
      }),
    ).toEqual({
      q: 'XIE',
      limit: 25,
      cursor: 'payload.signature',
    });
  });

  it.each([
    {},
    { q: '' },
    { q: 'A' },
    { q: '  ' },
    { q: 'A'.repeat(129) },
    { q: 123 },
    { q: 'XIE', limit: 101 },
    { q: 'XIE', offset: 100 },
  ])('rejects invalid search query %j', (query) => {
    expect(PeopleSearchQuerySchema.safeParse(query).success).toBe(false);
  });

  it('accepts search results', () => {
    expect(
      PeopleSearchResponseSchema.safeParse({
        people: [student, faculty],
        nextCursor: null,
      }).success,
    ).toBe(true);
  });

  it('accepts empty search results', () => {
    expect(
      PeopleSearchResponseSchema.safeParse({
        people: [],
        nextCursor: null,
      }).success,
    ).toBe(true);
  });

  it('rejects oversized search results', () => {
    expect(
      PeopleSearchResponseSchema.safeParse({
        people: Array.from({ length: 101 }, () => student),
        nextCursor: null,
      }).success,
    ).toBe(false);
  });

  it('accepts a faculty profile with designation', () => {
    expect(
      PersonProfileResponseSchema.safeParse({
        person: {
          ...faculty,
          designation: 'Professor',
        },
      }).success,
    ).toBe(true);
  });

  it('accepts a student profile with null designation', () => {
    expect(
      PersonProfileResponseSchema.safeParse({
        person: {
          ...student,
          designation: null,
        },
      }).success,
    ).toBe(true);
  });

  it('rejects sensitive profile fields', () => {
    expect(
      PersonProfileResponseSchema.safeParse({
        person: {
          ...faculty,
          designation: 'Professor',
          totpSecret: 'secret',
        },
      }).success,
    ).toBe(false);
  });
});

describe('Person name length constraints', () => {
  it('accepts a name containing 250 ASCII characters', () => {
    expect(
      PersonSummarySchema.safeParse({
        ...student,
        fullName: 'A'.repeat(250),
      }).success,
    ).toBe(true);
  });

  it('rejects a name exceeding 250 ASCII characters', () => {
    expect(
      PersonSummarySchema.safeParse({
        ...student,
        fullName: 'A'.repeat(251),
      }).success,
    ).toBe(false);
  });
});

describe('Person department and division constraints', () => {
  it('accepts maximum-length student department and division', () => {
    const person = {
      ...student,
      department: 'A'.repeat(128),
      division: 'B'.repeat(32),
    };

    expect(PersonSummarySchema.parse(person)).toEqual(person);
  });

  it('normalizes maximum-length student fields', () => {
    const department = 'A'.repeat(128);
    const division = 'B'.repeat(32);

    const result = PersonSummarySchema.parse({
      ...student,
      department: `  ${department}  `,
      division: `  ${division}  `,
    });

    expect(result.department).toBe(department);
    expect(result.division).toBe(division);
  });

  it.each([
    { department: 'A'.repeat(129) },
    { division: 'B'.repeat(33) },
    { division: 'B'.repeat(64) },
  ])('rejects oversized student fields %j', (overrides) => {
    expect(
      PersonSummarySchema.safeParse({
        ...student,
        ...overrides,
      }).success,
    ).toBe(false);
  });

  it('accepts a maximum-length faculty department', () => {
    expect(
      PersonSummarySchema.safeParse({
        ...faculty,
        department: 'A'.repeat(128),
      }).success,
    ).toBe(true);
  });

  it('rejects an oversized faculty department', () => {
    expect(
      PersonSummarySchema.safeParse({
        ...faculty,
        department: 'A'.repeat(129),
      }).success,
    ).toBe(false);
  });

  it('accepts maximum-length fields in a student profile', () => {
    expect(
      PersonProfileResponseSchema.safeParse({
        person: {
          ...student,
          department: 'A'.repeat(128),
          division: 'B'.repeat(32),
          designation: null,
        },
      }).success,
    ).toBe(true);
  });

  it.each([{ department: 'A'.repeat(129) }, { division: 'B'.repeat(33) }])(
    'rejects oversized profile fields %j',
    (overrides) => {
      expect(
        PersonProfileResponseSchema.safeParse({
          person: {
            ...student,
            designation: null,
            ...overrides,
          },
        }).success,
      ).toBe(false);
    },
  );

  it.each([{ department: 'A'.repeat(129) }, { division: 'B'.repeat(33) }])(
    'rejects oversized search-result fields %j',
    (overrides) => {
      expect(
        PeopleSearchResponseSchema.safeParse({
          people: [{ ...student, ...overrides }],
          nextCursor: null,
        }).success,
      ).toBe(false);
    },
  );
});

describe('Contextual people pagination', () => {
  const exchange = (limit: unknown, count: number, nextCursor: unknown = null) => ({
    query: { q: 'Synthetic', limit },
    response: {
      people: Array.from({ length: count }, (_, index) => ({
        ...student,
        xieId: `XIE${String(index + 1).padStart(4, '0')}`,
      })),
      nextCursor,
    },
  });

  it.each([
    [1, 0],
    [1, 1],
    [25, 24],
    [25, 25],
    [50, 50],
    [100, 100],
    ['25', 25],
    [undefined, 50],
  ])('accepts limit %s with %s records', (limit, count) => {
    expect(PeopleSearchExchangeSchema.safeParse(exchange(limit, count)).success).toBe(true);
  });

  it.each([
    [1, 2],
    [25, 26],
    [50, 51],
    ['25', 26],
    [undefined, 51],
    [100, 101],
  ])('rejects limit %s with %s records', (limit, count) => {
    expect(PeopleSearchExchangeSchema.safeParse(exchange(limit, count)).success).toBe(false);
  });

  it.each([0, -1, 101, 1.5, 'invalid', null, true])('rejects invalid limit %j', (limit) => {
    expect(PeopleSearchExchangeSchema.safeParse(exchange(limit, 0)).success).toBe(false);
  });

  it('normalizes string limits', () => {
    expect(PeopleSearchExchangeSchema.parse(exchange('25', 1)).query.limit).toBe(25);
  });

  it('applies the default limit', () => {
    expect(PeopleSearchExchangeSchema.parse(exchange(undefined, 1)).query.limit).toBe(50);
  });

  it.each([0, 1, 24, 25])('accepts continuation cursor with %s records', (count) => {
    expect(PeopleSearchExchangeSchema.safeParse(exchange(25, count, 'next-page')).success).toBe(
      true,
    );
  });

  it('rejects an invalid continuation cursor', () => {
    expect(PeopleSearchExchangeSchema.safeParse(exchange(25, 1, 'invalid cursor')).success).toBe(
      false,
    );
  });

  it('reports the contextual issue on the people collection', () => {
    const result = PeopleSearchExchangeSchema.safeParse(exchange(1, 2));

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          code: 'custom',
          path: ['response', 'people'],
          message: 'Response record count must not exceed the requested limit',
        }),
      );
    }
  });

  it('rejects unexpected exchange properties', () => {
    expect(
      PeopleSearchExchangeSchema.safeParse({
        ...exchange(25, 1),
        unexpected: true,
      }).success,
    ).toBe(false);
  });

  it('rejects invalid search queries', () => {
    expect(
      PeopleSearchExchangeSchema.safeParse({
        ...exchange(25, 1),
        query: { q: '', limit: 25 },
      }).success,
    ).toBe(false);
  });

  it('rejects invalid person records', () => {
    expect(
      PeopleSearchExchangeSchema.safeParse({
        query: { q: 'Synthetic', limit: 25 },
        response: { people: [{}], nextCursor: null },
      }).success,
    ).toBe(false);
  });

  it('does not mutate the input', () => {
    const input = exchange('25', 1);
    const original = structuredClone(input);

    PeopleSearchExchangeSchema.parse(input);

    expect(input).toEqual(original);
  });
});
