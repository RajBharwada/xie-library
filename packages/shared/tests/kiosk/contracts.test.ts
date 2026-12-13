import { describe, expect, it } from 'vitest';

import {
  DepartmentSchema,
  KioskAttendanceActionSchema,
  KioskDisplayPersonSchema,
  KioskModeSchema,
  KioskScanOutcomeSchema,
  KioskScanRequestSchema,
  KioskScanResponseSchema,
  PersonIdentifierSchema,
  RequestIdSchema,
  UtcTimestampSchema,
} from '../../src/index.js';

import type {
  KioskAttendanceAction,
  KioskDisplayPerson,
  KioskMode,
  KioskScanOutcome,
  KioskScanRequest,
  KioskScanResponse,
} from '../../src/index.js';

const scannedAt = '2026-12-12T04:30:00.000Z';

const request: KioskScanRequest = {
  scanId: '550e8400-e29b-41d4-a716-446655440000',
  barcode: 'STUDENT-001',
  scannedAt,
};

const person: KioskDisplayPerson = {
  firstName: 'Aarav',
  department: 'Computer Engineering',
};

const responses = [
  {
    outcome: 'WELCOME',
    attendanceAction: 'ENTRY',
    person,
    scannedAt,
  },
  {
    outcome: 'GOODBYE',
    attendanceAction: 'EXIT',
    person,
    scannedAt,
  },
  {
    outcome: 'INVALID_ID',
    scannedAt,
  },
  {
    outcome: 'INACTIVE_ID',
    scannedAt,
  },
  {
    outcome: 'ALREADY_LOGGED',
    person,
    scannedAt,
  },
] satisfies KioskScanResponse[];

const malformedValues: unknown[] = [
  undefined,
  null,
  true,
  false,
  0,
  1,
  -1,
  NaN,
  Infinity,
  '',
  [],
  {},
];

describe('KioskModeSchema', () => {
  const validModes: KioskMode[] = ['ENTRY_ONLY', 'ENTRY_EXIT'];

  it.each(validModes)('accepts %s', (mode) => {
    expect(KioskModeSchema.parse(mode)).toBe(mode);
  });

  const invalidModes: unknown[] = [
    'entry_only',
    'entry_exit',
    'Entry_Only',
    'ENTRY',
    'EXIT',
    'ENTRY_ONLY ',
    ' ENTRY_EXIT',
    'UNKNOWN',
    ...malformedValues,
  ];

  it.each(invalidModes.map((value) => ({ value })))('rejects invalid mode %#', ({ value }) => {
    expect(KioskModeSchema.safeParse(value).success).toBe(false);
  });
});

describe('KioskScanOutcomeSchema', () => {
  const validOutcomes: KioskScanOutcome[] = [
    'WELCOME',
    'GOODBYE',
    'INVALID_ID',
    'INACTIVE_ID',
    'ALREADY_LOGGED',
  ];

  it.each(validOutcomes)('accepts %s', (outcome) => {
    expect(KioskScanOutcomeSchema.parse(outcome)).toBe(outcome);
  });

  const invalidOutcomes: unknown[] = [
    'welcome',
    'goodbye',
    'invalid_id',
    'inactive_id',
    'already_logged',
    'SUCCESS',
    'ERROR',
    'OFFLINE_PENDING',
    'PROCESSING',
    'WELCOME ',
    ...malformedValues,
  ];

  it.each(invalidOutcomes.map((value) => ({ value })))(
    'rejects invalid outcome %#',
    ({ value }) => {
      expect(KioskScanOutcomeSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('KioskAttendanceActionSchema', () => {
  const validActions: KioskAttendanceAction[] = ['ENTRY', 'EXIT'];

  it.each(validActions)('accepts %s', (action) => {
    expect(KioskAttendanceActionSchema.parse(action)).toBe(action);
  });

  const invalidActions: unknown[] = [
    'entry',
    'exit',
    'WELCOME',
    'GOODBYE',
    'DELETE',
    'UPDATE',
    'ENTRY ',
    ...malformedValues,
  ];

  it.each(invalidActions.map((value) => ({ value })))('rejects invalid action %#', ({ value }) => {
    expect(KioskAttendanceActionSchema.safeParse(value).success).toBe(false);
  });
});

describe('KioskScanRequestSchema', () => {
  it('accepts the complete canonical request', () => {
    expect(KioskScanRequestSchema.parse(request)).toEqual(request);
  });

  it('reuses the shared identifier and timestamp primitives', () => {
    expect(KioskScanRequestSchema.shape.scanId).toBe(RequestIdSchema);
    expect(KioskScanRequestSchema.shape.barcode).toBe(PersonIdentifierSchema);
    expect(KioskScanRequestSchema.shape.scannedAt).toBe(UtcTimestampSchema);
  });

  it.each([
    'A',
    'A'.repeat(128),
    'STUDENT-001',
    '0000123456',
    'FACULTY-001',
    'ABC/123',
    'ABC-123_456',
  ])('accepts valid barcode %#', (barcode) => {
    expect(
      KioskScanRequestSchema.parse({
        ...request,
        barcode,
      }).barcode,
    ).toBe(barcode);
  });

  it('trims barcode whitespace without changing its identity', () => {
    expect(
      KioskScanRequestSchema.parse({
        ...request,
        barcode: '  0000123456  ',
      }).barcode,
    ).toBe('0000123456');
  });

  it('does not change barcode case', () => {
    expect(
      KioskScanRequestSchema.parse({
        ...request,
        barcode: 'AbC-123',
      }).barcode,
    ).toBe('AbC-123');
  });

  const invalidBarcodes: unknown[] = [
    '',
    ' ',
    '\t\n',
    'A'.repeat(129),
    undefined,
    null,
    123456,
    true,
    false,
    {},
    [],
    ['STUDENT-001'],
  ];

  it.each(invalidBarcodes.map((value) => ({ value })))(
    'rejects invalid barcode %#',
    ({ value }) => {
      expect(
        KioskScanRequestSchema.safeParse({
          ...request,
          barcode: value,
        }).success,
      ).toBe(false);
    },
  );

  const invalidScanIds: unknown[] = [
    '',
    'not-a-uuid',
    '550e8400-e29b-11d4-a716-446655440000',
    '550e8400-e29b-71d4-a716-446655440000',
    '550e8400-e29b-41d4-0716-446655440000',
    '00000000-0000-0000-0000-000000000000',
    ` ${request.scanId}`,
    `${request.scanId} `,
    undefined,
    null,
    123,
    {},
    [],
  ];

  it.each(invalidScanIds.map((value) => ({ value })))(
    'rejects invalid scan UUID %#',
    ({ value }) => {
      expect(
        KioskScanRequestSchema.safeParse({
          ...request,
          scanId: value,
        }).success,
      ).toBe(false);
    },
  );

  it.each([
    '2026-12-12T04:30:00Z',
    '2026-12-12T04:30:00.0Z',
    '2026-12-12T04:30:00.000Z',
    '2026-12-12T04:30:00.000001Z',
    '2024-02-29T23:59:59.999Z',
  ])('accepts valid UTC timestamp %s', (timestamp) => {
    expect(
      KioskScanRequestSchema.parse({
        ...request,
        scannedAt: timestamp,
      }).scannedAt,
    ).toBe(timestamp);
  });

  const invalidTimestamps: unknown[] = [
    '2026-12-12',
    '2026-12-12T04:30:00',
    '2026-12-12T10:00:00+05:30',
    '2026-12-12T04:30:00+00:00',
    '2026-02-29T04:30:00Z',
    '2026-13-12T04:30:00Z',
    '2026-12-32T04:30:00Z',
    '2026-12-12T24:00:00Z',
    '2026-12-12T04:60:00Z',
    '2026-12-12T04:30:60Z',
    `${scannedAt} `,
    ` ${scannedAt}`,
    '',
    undefined,
    null,
    1797049800000,
    new Date(scannedAt),
    {},
    [],
  ];

  it.each(invalidTimestamps.map((value) => ({ value })))(
    'rejects invalid timestamp %#',
    ({ value }) => {
      expect(
        KioskScanRequestSchema.safeParse({
          ...request,
          scannedAt: value,
        }).success,
      ).toBe(false);
    },
  );

  it.each(['scanId', 'barcode', 'scannedAt'] as const)(
    'rejects missing required field %s',
    (field) => {
      const candidate: Record<string, unknown> = { ...request };
      delete candidate[field];

      expect(KioskScanRequestSchema.safeParse(candidate).success).toBe(false);
    },
  );

  it.each(['scanId', 'barcode', 'scannedAt'] as const)(
    'rejects undefined required field %s',
    (field) => {
      expect(
        KioskScanRequestSchema.safeParse({
          ...request,
          [field]: undefined,
        }).success,
      ).toBe(false);
    },
  );

  it.each(malformedValues.map((value) => ({ value })))(
    'rejects malformed request root %#',
    ({ value }) => {
      expect(KioskScanRequestSchema.safeParse(value).success).toBe(false);
    },
  );

  it('does not mutate the input request', () => {
    const candidate = Object.freeze({
      ...request,
      barcode: '  STUDENT-001  ',
    });

    expect(KioskScanRequestSchema.parse(candidate).barcode).toBe('STUDENT-001');

    expect(candidate.barcode).toBe('  STUDENT-001  ');
  });
});

describe('KioskDisplayPersonSchema', () => {
  it('accepts the canonical display person', () => {
    expect(KioskDisplayPersonSchema.parse(person)).toEqual(person);
  });

  it('reuses the canonical department schema', () => {
    expect(KioskDisplayPersonSchema.shape.department).toBe(DepartmentSchema);
  });

  it.each(['A', 'A'.repeat(250), 'Aarav', 'Anne-Marie', "O'Connor", 'José', 'आरव', 'રાજ'])(
    'accepts valid first name %#',
    (firstName) => {
      expect(
        KioskDisplayPersonSchema.parse({
          ...person,
          firstName,
        }).firstName,
      ).toBe(firstName);
    },
  );

  it.each(['A', 'A'.repeat(128), 'Computer Engineering', 'Electronics and Telecommunication'])(
    'accepts valid department %#',
    (department) => {
      expect(
        KioskDisplayPersonSchema.parse({
          ...person,
          department,
        }).department,
      ).toBe(department);
    },
  );

  it('normalizes surrounding display whitespace', () => {
    expect(
      KioskDisplayPersonSchema.parse({
        firstName: '  Aarav  ',
        department: '  Computer Engineering  ',
      }),
    ).toEqual(person);
  });

  const invalidNames: unknown[] = [
    '',
    ' ',
    '\t\n',
    'A'.repeat(251),
    undefined,
    null,
    123,
    true,
    {},
    [],
  ];

  it.each(invalidNames.map((value) => ({ value })))(
    'rejects invalid first name %#',
    ({ value }) => {
      expect(
        KioskDisplayPersonSchema.safeParse({
          ...person,
          firstName: value,
        }).success,
      ).toBe(false);
    },
  );

  const invalidDepartments: unknown[] = [
    '',
    ' ',
    '\t\n',
    'A'.repeat(129),
    undefined,
    null,
    123,
    true,
    {},
    [],
  ];

  it.each(invalidDepartments.map((value) => ({ value })))(
    'rejects invalid department %#',
    ({ value }) => {
      expect(
        KioskDisplayPersonSchema.safeParse({
          ...person,
          department: value,
        }).success,
      ).toBe(false);
    },
  );

  it.each(['firstName', 'department'] as const)('rejects missing field %s', (field) => {
    const candidate: Record<string, unknown> = { ...person };
    delete candidate[field];

    expect(KioskDisplayPersonSchema.safeParse(candidate).success).toBe(false);
  });

  it.each(malformedValues.map((value) => ({ value })))(
    'rejects malformed display person %#',
    ({ value }) => {
      expect(KioskDisplayPersonSchema.safeParse(value).success).toBe(false);
    },
  );

  it('does not mutate display person input', () => {
    const candidate = Object.freeze({
      firstName: '  Aarav  ',
      department: '  Computer Engineering  ',
    });

    expect(KioskDisplayPersonSchema.parse(candidate)).toEqual(person);
    expect(candidate.firstName).toBe('  Aarav  ');
    expect(candidate.department).toBe('  Computer Engineering  ');
  });
});

describe('KioskScanResponseSchema', () => {
  it.each(responses.map((response) => ({ response })))(
    'accepts canonical $response.outcome response',
    ({ response }) => {
      expect(KioskScanResponseSchema.parse(response)).toEqual(response);
    },
  );

  it.each(responses.map((response) => ({ response })))(
    'rejects missing timestamp for $response.outcome',
    ({ response }) => {
      const candidate: Record<string, unknown> = { ...response };
      delete candidate.scannedAt;

      expect(KioskScanResponseSchema.safeParse(candidate).success).toBe(false);
    },
  );

  it.each(responses.map((response) => ({ response })))(
    'rejects missing outcome for $response.outcome',
    ({ response }) => {
      const candidate: Record<string, unknown> = { ...response };
      delete candidate.outcome;

      expect(KioskScanResponseSchema.safeParse(candidate).success).toBe(false);
    },
  );

  it.each(responses.map((response) => ({ response })))(
    'rejects invalid timestamp for $response.outcome',
    ({ response }) => {
      expect(
        KioskScanResponseSchema.safeParse({
          ...response,
          scannedAt: '2026-12-12T10:00:00+05:30',
        }).success,
      ).toBe(false);
    },
  );

  it.each(['WELCOME', 'GOODBYE', 'ALREADY_LOGGED'] as const)(
    'requires display person for %s',
    (outcome) => {
      const candidate = responses.find((response) => response.outcome === outcome);

      expect(candidate).toBeDefined();

      const incomplete: Record<string, unknown> = { ...candidate };
      delete incomplete.person;

      expect(KioskScanResponseSchema.safeParse(incomplete).success).toBe(false);
    },
  );

  it.each([
    {
      outcome: 'WELCOME',
      attendanceAction: 'EXIT',
    },
    {
      outcome: 'GOODBYE',
      attendanceAction: 'ENTRY',
    },
  ])(
    'rejects $outcome with incorrect $attendanceAction action',
    ({ outcome, attendanceAction }) => {
      expect(
        KioskScanResponseSchema.safeParse({
          outcome,
          attendanceAction,
          person,
          scannedAt,
        }).success,
      ).toBe(false);
    },
  );

  it.each(['WELCOME', 'GOODBYE'] as const)('requires attendance action for %s', (outcome) => {
    expect(
      KioskScanResponseSchema.safeParse({
        outcome,
        person,
        scannedAt,
      }).success,
    ).toBe(false);
  });

  it.each(['INVALID_ID', 'INACTIVE_ID', 'ALREADY_LOGGED'] as const)(
    'rejects attendance action for %s',
    (outcome) => {
      const response = responses.find((candidate) => candidate.outcome === outcome);

      expect(response).toBeDefined();

      for (const attendanceAction of ['ENTRY', 'EXIT']) {
        expect(
          KioskScanResponseSchema.safeParse({
            ...response,
            attendanceAction,
          }).success,
        ).toBe(false);
      }
    },
  );

  it.each(malformedValues.map((value) => ({ value })))(
    'rejects malformed response root %#',
    ({ value }) => {
      expect(KioskScanResponseSchema.safeParse(value).success).toBe(false);
    },
  );

  it('rejects an unsupported response outcome', () => {
    expect(
      KioskScanResponseSchema.safeParse({
        outcome: 'SUCCESS',
        scannedAt,
      }).success,
    ).toBe(false);
  });

  it('supports discriminated response type narrowing', () => {
    for (const candidate of responses) {
      const response = KioskScanResponseSchema.parse(candidate);

      switch (response.outcome) {
        case 'WELCOME':
          expect(response.attendanceAction).toBe('ENTRY');
          expect(response.person).toEqual(person);
          break;

        case 'GOODBYE':
          expect(response.attendanceAction).toBe('EXIT');
          expect(response.person).toEqual(person);
          break;

        case 'ALREADY_LOGGED':
          expect(response.person).toEqual(person);
          expect('attendanceAction' in response).toBe(false);
          break;

        case 'INVALID_ID':
        case 'INACTIVE_ID':
          expect('person' in response).toBe(false);
          expect('attendanceAction' in response).toBe(false);
          break;

        default: {
          const exhaustive: never = response;
          throw new Error(`Unexpected response: ${String(exhaustive)}`);
        }
      }
    }
  });
});
