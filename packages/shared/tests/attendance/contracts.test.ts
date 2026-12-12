import { describe, expect, it } from 'vitest';

import {
  ManualEntryRequestSchema,
  ManualEntryResponseSchema,
  PersonVisitsQuerySchema,
  VisitRecordSchema,
  VisitsQuerySchema,
  VisitsExchangeSchema,
  PersonVisitsExchangeSchema,
  VisitsResponseSchema,
} from '../../src/attendance/contracts.js';

const visit = {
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

const range = {
  from: '2026-12-01',
  to: '2026-12-12',
};

const request = {
  requestId: '550e8400-e29b-41d4-a716-446655440000',
  identifier: 'XIE0001',
};

describe('Attendance API contracts', () => {
  it('accepts an entry-only visit', () => {
    expect(VisitRecordSchema.parse(visit)).toEqual(visit);
  });

  it('preserves large visit identifiers', () => {
    expect(VisitRecordSchema.parse(visit).id).toBe('9007199254740993');
  });

  it('accepts an open entry-exit visit', () => {
    expect(
      VisitRecordSchema.safeParse({
        ...visit,
        mode: 'entry_exit',
      }).success,
    ).toBe(true);
  });

  it('accepts a completed entry-exit visit', () => {
    expect(
      VisitRecordSchema.safeParse({
        ...visit,
        mode: 'entry_exit',
        exitAt: '2026-12-12T06:30:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('accepts an automatically closed visit', () => {
    expect(
      VisitRecordSchema.safeParse({
        ...visit,
        mode: 'entry_exit',
        autoClosed: true,
      }).success,
    ).toBe(true);
  });

  it('accepts faculty attendance', () => {
    expect(
      VisitRecordSchema.safeParse({
        ...visit,
        personType: 'faculty',
        year: null,
        division: null,
      }).success,
    ).toBe(true);
  });

  it.each([
    { id: 123 },
    { id: '0' },
    { xieId: '' },
    { year: null },
    { division: null },
    { personType: 'faculty' },
    { mode: 'ENTRY_ONLY' },
    { source: 'automatic' },
    { autoClosed: true },
    { exitAt: '2026-12-12T06:30:00.000Z' },
    {
      mode: 'entry_exit',
      exitAt: '2026-12-12T03:30:00.000Z',
    },
    {
      mode: 'entry_exit',
      exitAt: '2026-12-12T06:30:00.000Z',
      autoClosed: true,
    },
    { entryAt: '2026-12-12T10:00:00+05:30' },
    { token: 'secret' },
  ])('rejects invalid visit %j', (overrides) => {
    expect(
      VisitRecordSchema.safeParse({
        ...visit,
        ...overrides,
      }).success,
    ).toBe(false);
  });

  it('applies default visit pagination', () => {
    expect(VisitsQuerySchema.parse(range)).toEqual({
      ...range,
      limit: 50,
    });
  });

  it('accepts filtered and paginated visits', () => {
    expect(
      VisitsQuerySchema.parse({
        ...range,
        personType: 'student',
        year: '2',
        limit: '25',
        cursor: 'payload.signature',
      }),
    ).toEqual({
      ...range,
      personType: 'student',
      year: 2,
      limit: 25,
      cursor: 'payload.signature',
    });
  });

  it.each([
    { to: '2026-11-30' },
    { limit: 101 },
    { offset: 100 },
    { personType: 'faculty', year: '2' },
    { personType: 'faculty', division: 'A' },
    { cursor: 'invalid cursor' },
  ])('rejects invalid visit query %j', (overrides) => {
    expect(
      VisitsQuerySchema.safeParse({
        ...range,
        ...overrides,
      }).success,
    ).toBe(false);
  });

  it('preserves reporting validation for person visits', () => {
    expect(
      PersonVisitsQuerySchema.safeParse({
        ...range,
        personType: 'faculty',
        year: 2,
      }).success,
    ).toBe(false);
  });

  it('accepts a visit page', () => {
    expect(
      VisitsResponseSchema.safeParse({
        visits: [visit],
        nextCursor: null,
      }).success,
    ).toBe(true);
  });

  it('accepts an empty visit page', () => {
    expect(
      VisitsResponseSchema.safeParse({
        visits: [],
        nextCursor: null,
      }).success,
    ).toBe(true);
  });

  it('rejects oversized visit pages', () => {
    expect(
      VisitsResponseSchema.safeParse({
        visits: Array.from({ length: 101 }, () => visit),
        nextCursor: null,
      }).success,
    ).toBe(false);
  });

  it('accepts a manual-entry request', () => {
    expect(ManualEntryRequestSchema.parse(request)).toEqual(request);
  });

  it('preserves leading zeros in manual identifiers', () => {
    expect(
      ManualEntryRequestSchema.parse({
        ...request,
        identifier: ' 000123 ',
      }).identifier,
    ).toBe('000123');
  });

  it.each([
    { requestId: 'invalid' },
    { identifier: '' },
    { identifier: 123 },
    { identifier: 'A'.repeat(129) },
    { entryAt: '2026-12-12T04:30:00Z' },
    { staffId: 'spoofed' },
    { source: 'scan' },
    { mode: 'entry_exit' },
  ])('rejects invalid manual-entry request %j', (overrides) => {
    expect(
      ManualEntryRequestSchema.safeParse({
        ...request,
        ...overrides,
      }).success,
    ).toBe(false);
  });

  it('accepts a manual-entry result', () => {
    expect(
      ManualEntryResponseSchema.safeParse({
        visit: {
          ...visit,
          source: 'manual',
        },
      }).success,
    ).toBe(true);
  });

  it('rejects scan results as manual-entry responses', () => {
    expect(
      ManualEntryResponseSchema.safeParse({
        visit,
      }).success,
    ).toBe(false);
  });

  it('rejects completed exits as manual-entry responses', () => {
    expect(
      ManualEntryResponseSchema.safeParse({
        visit: {
          ...visit,
          source: 'manual',
          mode: 'entry_exit',
          exitAt: '2026-12-12T06:30:00.000Z',
        },
      }).success,
    ).toBe(false);
  });

  it('rejects automatically closed manual-entry responses', () => {
    expect(
      ManualEntryResponseSchema.safeParse({
        visit: {
          ...visit,
          source: 'manual',
          mode: 'entry_exit',
          autoClosed: true,
        },
      }).success,
    ).toBe(false);
  });
});

describe('Visit name length constraints', () => {
  it('accepts a name containing 250 ASCII characters', () => {
    expect(
      VisitRecordSchema.safeParse({
        ...visit,
        fullName: 'A'.repeat(250),
      }).success,
    ).toBe(true);
  });

  it('rejects a name exceeding 250 ASCII characters', () => {
    expect(
      VisitRecordSchema.safeParse({
        ...visit,
        fullName: 'A'.repeat(251),
      }).success,
    ).toBe(false);
  });
});

describe('Attendance department and division constraints', () => {
  it('accepts maximum-length visit snapshot fields', () => {
    const record = {
      ...visit,
      department: 'A'.repeat(128),
      division: 'B'.repeat(32),
    };

    expect(VisitRecordSchema.parse(record)).toEqual(record);
  });

  it('normalizes maximum-length visit snapshot fields', () => {
    const department = 'A'.repeat(128);
    const division = 'B'.repeat(32);

    const result = VisitRecordSchema.parse({
      ...visit,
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
  ])('rejects oversized visit snapshot fields %j', (overrides) => {
    expect(
      VisitRecordSchema.safeParse({
        ...visit,
        ...overrides,
      }).success,
    ).toBe(false);
  });

  it('accepts a maximum-length faculty visit department', () => {
    expect(
      VisitRecordSchema.safeParse({
        ...visit,
        personType: 'faculty',
        department: 'A'.repeat(128),
        year: null,
        division: null,
      }).success,
    ).toBe(true);
  });

  it('rejects an oversized faculty visit department', () => {
    expect(
      VisitRecordSchema.safeParse({
        ...visit,
        personType: 'faculty',
        department: 'A'.repeat(129),
        year: null,
        division: null,
      }).success,
    ).toBe(false);
  });

  it.each([{ department: 'A'.repeat(129) }, { division: 'B'.repeat(33) }])(
    'rejects oversized fields in visit pages %j',
    (overrides) => {
      expect(
        VisitsResponseSchema.safeParse({
          visits: [{ ...visit, ...overrides }],
          nextCursor: null,
        }).success,
      ).toBe(false);
    },
  );

  it.each([{ department: 'A'.repeat(129) }, { division: 'B'.repeat(33) }])(
    'rejects oversized manual-entry response fields %j',
    (overrides) => {
      expect(
        ManualEntryResponseSchema.safeParse({
          visit: {
            ...visit,
            source: 'manual',
            ...overrides,
          },
        }).success,
      ).toBe(false);
    },
  );
});

describe('Attendance reporting filter constraints', () => {
  it.each([
    ['visits', VisitsQuerySchema],
    ['person visits', PersonVisitsQuerySchema],
  ] as const)('accepts maximum-length %s filters', (_name, schema) => {
    const department = 'A'.repeat(128);
    const division = 'B'.repeat(32);

    const result = schema.parse({
      ...range,
      department,
      division,
    });

    expect(result.department).toBe(department);
    expect(result.division).toBe(division);
  });

  it.each([
    { department: 'A'.repeat(129) },
    { division: 'B'.repeat(33) },
    { division: 'B'.repeat(64) },
  ])('rejects oversized attendance filters %j', (overrides) => {
    expect(
      VisitsQuerySchema.safeParse({
        ...range,
        ...overrides,
      }).success,
    ).toBe(false);

    expect(
      PersonVisitsQuerySchema.safeParse({
        ...range,
        ...overrides,
      }).success,
    ).toBe(false);
  });
});

describe('Attendance reporting date-range limits', () => {
  const schemas = [
    ['VisitsQuerySchema', VisitsQuerySchema],
    ['PersonVisitsQuerySchema', PersonVisitsQuerySchema],
  ] as const;

  it.each(schemas)('%s accepts a 366-day range', (_name, schema) => {
    expect(
      schema.safeParse({
        from: '2028-01-01',
        to: '2028-12-31',
      }).success,
    ).toBe(true);
  });

  it.each(schemas)('%s rejects a 367-day range', (_name, schema) => {
    expect(
      schema.safeParse({
        from: '2028-01-01',
        to: '2029-01-01',
      }).success,
    ).toBe(false);
  });

  it.each(schemas)('%s accepts same-day reporting', (_name, schema) => {
    expect(
      schema.safeParse({
        from: '2026-12-12',
        to: '2026-12-12',
      }).success,
    ).toBe(true);
  });

  it.each(schemas)('%s rejects reversed ranges', (_name, schema) => {
    expect(
      schema.safeParse({
        from: '2026-12-31',
        to: '2026-01-01',
      }).success,
    ).toBe(false);
  });

  it.each(schemas)('%s preserves faculty restrictions', (_name, schema) => {
    expect(
      schema.safeParse({
        from: '2028-01-01',
        to: '2028-12-31',
        personType: 'faculty',
        division: 'A',
      }).success,
    ).toBe(false);
  });
});

describe('Contextual attendance pagination', () => {
  const schemas = [
    ['VisitsExchangeSchema', VisitsExchangeSchema],
    ['PersonVisitsExchangeSchema', PersonVisitsExchangeSchema],
  ] as const;

  const baseExchange = (limit: unknown, count: number, nextCursor: unknown = null) => ({
    query: {
      from: '2026-12-01',
      to: '2026-12-12',
      limit,
    },
    response: {
      visits: Array.from({ length: count }, (_, index) => ({
        ...visit,
        id: (BigInt(visit.id) + BigInt(index)).toString(),
      })),
      nextCursor,
    },
  });

  describe.each(schemas)('%s', (name, schema) => {
    const exchange = (limit: unknown, count: number, nextCursor: unknown = null) => {
      const input = baseExchange(limit, count, nextCursor);

      if (name === 'PersonVisitsExchangeSchema') {
        return {
          ...input,
          params: { xieId: visit.xieId },
        };
      }

      return input;
    };

    it.each([
      [1, 0],
      [1, 1],
      [25, 24],
      [25, 25],
      [50, 50],
      [100, 100],
      ['25', 25],
      [undefined, 50],
    ])('accepts limit %s with %s visits', (limit, count) => {
      expect(schema.safeParse(exchange(limit, count)).success).toBe(true);
    });

    it.each([
      [1, 2],
      [25, 26],
      [50, 51],
      ['25', 26],
      [undefined, 51],
      [100, 101],
    ])('rejects limit %s with %s visits', (limit, count) => {
      expect(schema.safeParse(exchange(limit, count)).success).toBe(false);
    });

    it.each([0, -1, 101, 1.5, 'invalid', null, true])('rejects invalid limit %j', (limit) => {
      expect(schema.safeParse(exchange(limit, 0)).success).toBe(false);
    });

    it('normalizes string limits', () => {
      expect(schema.parse(exchange('25', 1)).query.limit).toBe(25);
    });

    it('applies the default limit', () => {
      expect(schema.parse(exchange(undefined, 1)).query.limit).toBe(50);
    });

    it.each([0, 1, 24, 25])('accepts continuation cursor with %s visits', (count) => {
      expect(schema.safeParse(exchange(25, count, 'next-page')).success).toBe(true);
    });

    it('rejects an invalid continuation cursor', () => {
      expect(schema.safeParse(exchange(25, 1, 'invalid cursor')).success).toBe(false);
    });

    it('reports the contextual issue on the visits collection', () => {
      const result = schema.safeParse(exchange(1, 2));

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.issues).toContainEqual(
          expect.objectContaining({
            code: 'custom',
            path: ['response', 'visits'],
            message: 'Response record count must not exceed the requested limit',
          }),
        );
      }
    });

    it('rejects unexpected exchange properties', () => {
      expect(
        schema.safeParse({
          ...exchange(25, 1),
          unexpected: true,
        }).success,
      ).toBe(false);
    });

    it('preserves reporting date-range validation', () => {
      expect(
        schema.safeParse({
          ...exchange(25, 1),
          query: {
            from: '2026-12-12',
            to: '2026-12-01',
            limit: 25,
          },
        }).success,
      ).toBe(false);
    });

    it('preserves faculty filter validation', () => {
      expect(
        schema.safeParse({
          ...exchange(25, 1),
          query: {
            from: '2026-12-01',
            to: '2026-12-12',
            personType: 'faculty',
            year: 2,
            limit: 25,
          },
        }).success,
      ).toBe(false);
    });

    it('rejects invalid visit records', () => {
      expect(
        schema.safeParse({
          ...exchange(25, 1),
          response: { visits: [{}], nextCursor: null },
        }).success,
      ).toBe(false);
    });

    it('does not mutate the input', () => {
      const input = exchange('25', 1);
      const original = structuredClone(input);

      schema.parse(input);

      expect(input).toEqual(original);
    });
  });
});
