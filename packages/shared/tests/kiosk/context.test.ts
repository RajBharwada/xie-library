import { describe, expect, it } from 'vitest';

import {
  KioskScanExchangeSchema,
  KioskScanRequestSchema,
  KioskScanResponseSchema,
} from '../../src/index.js';

import type { KioskScanExchange, KioskScanRequest, KioskScanResponse } from '../../src/index.js';

const scannedAt = '2026-12-12T04:30:00.000Z';

const request: KioskScanRequest = {
  scanId: '550e8400-e29b-41d4-a716-446655440000',
  barcode: 'STUDENT-001',
  scannedAt,
};

const person = {
  firstName: 'Synthetic',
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

const validExchange: KioskScanExchange = {
  request,
  response: {
    outcome: 'WELCOME',
    attendanceAction: 'ENTRY',
    person,
    scannedAt,
  },
};

const equivalentTimestamps = [
  ['2026-12-12T04:30:00Z', '2026-12-12T04:30:00.000Z'],
  ['2026-12-12T04:30:00.1Z', '2026-12-12T04:30:00.100Z'],
  ['2026-12-12T04:30:00.123Z', '2026-12-12T04:30:00.123000Z'],
  ['2026-12-12T04:30:00.000001Z', '2026-12-12T04:30:00.000001000Z'],
  ['2026-12-12T04:30:00.123456789Z', '2026-12-12T04:30:00.123456789000Z'],
  ['2026-12-12T04:30:00.000000000001Z', '2026-12-12T04:30:00.0000000000010Z'],
  ['2024-02-29T23:59:59Z', '2024-02-29T23:59:59.000Z'],
  ['2026-12-31T23:59:59.999Z', '2026-12-31T23:59:59.999000Z'],
] as const;

const differentTimestamps = [
  ['2026-12-12T04:30:00Z', '2026-12-12T04:30:01Z'],
  ['2026-12-12T04:30:00.000Z', '2026-12-12T04:30:00.001Z'],
  ['2026-12-12T04:30:00.000001Z', '2026-12-12T04:30:00.000002Z'],
  ['2026-12-12T04:30:00.123456789Z', '2026-12-12T04:30:00.123456790Z'],
  ['2026-12-12T04:30:00.000000000001Z', '2026-12-12T04:30:00.000000000002Z'],
  ['2026-12-12T04:29:59.999Z', '2026-12-12T04:30:00Z'],
  ['2026-12-12T04:30:00Z', '2026-12-12T04:31:00Z'],
  ['2026-12-12T04:30:00Z', '2026-12-12T05:30:00Z'],
  ['2026-12-12T23:59:59.999Z', '2026-12-13T00:00:00Z'],
  ['2026-12-31T23:59:59.999Z', '2027-01-01T00:00:00Z'],
  ['2024-02-29T23:59:59.999Z', '2024-03-01T00:00:00Z'],
  ['2026-12-12T04:30:00Z', '2026-12-19T04:30:00Z'],
] as const;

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
  -Infinity,
  '',
  'invalid',
  ' ',
  [],
  [null],
  {},
  { unexpected: true },
  new Date(scannedAt),
];

describe('KioskScanExchangeSchema', () => {
  it('reuses the canonical request and response schemas', () => {
    expect(KioskScanExchangeSchema.shape.request).toBe(KioskScanRequestSchema);

    expect(KioskScanExchangeSchema.shape.response).toBe(KioskScanResponseSchema);
  });

  it.each(responses.map((response) => ({ response })))(
    'accepts matching $response.outcome exchange',
    ({ response }) => {
      expect(
        KioskScanExchangeSchema.parse({
          request,
          response,
        }),
      ).toEqual({
        request,
        response,
      });
    },
  );

  it('normalizes the request barcode without changing the timestamp', () => {
    const result = KioskScanExchangeSchema.parse({
      ...validExchange,
      request: {
        ...request,
        barcode: '  STUDENT-001  ',
      },
    });

    expect(result.request.barcode).toBe('STUDENT-001');
    expect(result.request.scannedAt).toBe(scannedAt);
    expect(result.response.scannedAt).toBe(scannedAt);
  });
});

describe('Equivalent timestamp representations', () => {
  const cases = responses.flatMap((response) =>
    equivalentTimestamps.flatMap(([left, right]) => [
      {
        response,
        requestTimestamp: left,
        responseTimestamp: right,
      },
      {
        response,
        requestTimestamp: right,
        responseTimestamp: left,
      },
    ]),
  );

  it.each(cases)(
    'accepts equivalent timestamps for $response.outcome, case %#',
    ({ response, requestTimestamp, responseTimestamp }) => {
      const candidate = {
        request: {
          ...request,
          scannedAt: requestTimestamp,
        },
        response: {
          ...response,
          scannedAt: responseTimestamp,
        },
      };

      expect(KioskScanExchangeSchema.parse(candidate)).toEqual(candidate);
    },
  );
});

describe('Timestamp mismatch rejection', () => {
  const cases = responses.flatMap((response) =>
    differentTimestamps.flatMap(([left, right]) => [
      {
        response,
        requestTimestamp: left,
        responseTimestamp: right,
      },
      {
        response,
        requestTimestamp: right,
        responseTimestamp: left,
      },
    ]),
  );

  it.each(cases)(
    'rejects timestamp mismatch for $response.outcome, case %#',
    ({ response, requestTimestamp, responseTimestamp }) => {
      const candidate = {
        request: {
          ...request,
          scannedAt: requestTimestamp,
        },
        response: {
          ...response,
          scannedAt: responseTimestamp,
        },
      };

      expect(KioskScanRequestSchema.safeParse(candidate.request).success).toBe(true);

      expect(KioskScanResponseSchema.safeParse(candidate.response).success).toBe(true);

      const result = KioskScanExchangeSchema.safeParse(candidate);

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              code: 'custom',
              path: ['response', 'scannedAt'],
              message: 'Response scan timestamp must match the original scan instant',
            }),
          ]),
        );
      }
    },
  );
});

describe('Offline replay contract', () => {
  const originalTimestamp = '2026-12-01T04:30:00.123456Z';
  const processingTimestamp = '2026-12-12T10:00:00.000Z';

  it.each(responses.map((response) => ({ response })))(
    'accepts original timestamp during $response.outcome replay',
    ({ response }) => {
      expect(
        KioskScanExchangeSchema.safeParse({
          request: {
            ...request,
            scannedAt: originalTimestamp,
          },
          response: {
            ...response,
            scannedAt: originalTimestamp,
          },
        }).success,
      ).toBe(true);
    },
  );

  it.each(responses.map((response) => ({ response })))(
    'rejects substituted processing timestamp for $response.outcome',
    ({ response }) => {
      expect(
        KioskScanExchangeSchema.safeParse({
          request: {
            ...request,
            scannedAt: originalTimestamp,
          },
          response: {
            ...response,
            scannedAt: processingTimestamp,
          },
        }).success,
      ).toBe(false);
    },
  );

  it('produces identical parsed results for repeated identical exchanges', () => {
    const first = KioskScanExchangeSchema.parse(validExchange);

    for (let index = 0; index < 10; index += 1) {
      expect(KioskScanExchangeSchema.parse(validExchange)).toEqual(first);
    }
  });
});

describe('Exchange structure and privacy', () => {
  it('rejects a missing request', () => {
    expect(
      KioskScanExchangeSchema.safeParse({
        response: validExchange.response,
      }).success,
    ).toBe(false);
  });

  it('rejects a missing response', () => {
    expect(
      KioskScanExchangeSchema.safeParse({
        request,
      }).success,
    ).toBe(false);
  });

  it.each([
    'deviceId',
    'device_id',
    'token',
    'authorization',
    'receivedAt',
    'processedAt',
    'metadata',
    'debug',
  ])('rejects unexpected exchange field %s', (field) => {
    expect(
      KioskScanExchangeSchema.safeParse({
        ...validExchange,
        [field]: 'synthetic',
      }).success,
    ).toBe(false);
  });

  it('rejects client-supplied device identity inside an exchange', () => {
    expect(
      KioskScanExchangeSchema.safeParse({
        ...validExchange,
        request: {
          ...request,
          deviceId: request.scanId,
        },
      }).success,
    ).toBe(false);
  });

  it.each(['INVALID_ID', 'INACTIVE_ID'] as const)(
    'rejects person disclosure inside %s exchange',
    (outcome) => {
      expect(
        KioskScanExchangeSchema.safeParse({
          request,
          response: {
            outcome,
            scannedAt,
            person,
          },
        }).success,
      ).toBe(false);
    },
  );

  it('does not mutate caller-owned exchange objects', () => {
    const candidate = Object.freeze({
      request: Object.freeze({
        ...request,
        barcode: '  STUDENT-001  ',
      }),
      response: Object.freeze({
        ...validExchange.response,
      }),
    });

    const before = JSON.stringify(candidate);

    expect(KioskScanExchangeSchema.safeParse(candidate).success).toBe(true);

    expect(JSON.stringify(candidate)).toBe(before);
  });
});

describe('Malformed-input robustness', () => {
  it.each(malformedValues.map((value) => ({ value })))(
    'rejects malformed exchange root %#',
    ({ value }) => {
      expect(KioskScanExchangeSchema.safeParse(value).success).toBe(false);
    },
  );

  it.each(malformedValues.map((value) => ({ value })))(
    'rejects malformed request object %#',
    ({ value }) => {
      expect(
        KioskScanExchangeSchema.safeParse({
          request: value,
          response: validExchange.response,
        }).success,
      ).toBe(false);
    },
  );

  it.each(malformedValues.map((value) => ({ value })))(
    'rejects malformed response object %#',
    ({ value }) => {
      expect(
        KioskScanExchangeSchema.safeParse({
          request,
          response: value,
        }).success,
      ).toBe(false);
    },
  );

  const requestMutationCases = ['scanId', 'barcode', 'scannedAt'].flatMap((field) =>
    malformedValues
      .filter((value) => field !== 'barcode' || value !== 'invalid')
      .map((value) => ({
        field,
        value,
      })),
  );

  it.each(requestMutationCases)('rejects malformed request $field, case %#', ({ field, value }) => {
    expect(
      KioskScanExchangeSchema.safeParse({
        ...validExchange,
        request: {
          ...request,
          [field]: value,
        },
      }).success,
    ).toBe(false);
  });

  const responseMutationCases = responses.flatMap((response) =>
    Object.keys(response).flatMap((field) =>
      malformedValues.map((value) => ({
        response,
        field,
        value,
      })),
    ),
  );

  it.each(responseMutationCases)(
    'rejects malformed $response.outcome $field, case %#',
    ({ response, field, value }) => {
      expect(
        KioskScanExchangeSchema.safeParse({
          request,
          response: {
            ...response,
            [field]: value,
          },
        }).success,
      ).toBe(false);
    },
  );

  it.each(malformedValues.map((value) => ({ value })))(
    'rejects simultaneously malformed timestamps %#',
    ({ value }) => {
      expect(
        KioskScanExchangeSchema.safeParse({
          request: {
            ...request,
            scannedAt: value,
          },
          response: {
            ...validExchange.response,
            scannedAt: value,
          },
        }).success,
      ).toBe(false);
    },
  );

  it('rejects multiple simultaneous structural violations', () => {
    const result = KioskScanExchangeSchema.safeParse({
      request: {
        scanId: null,
        barcode: [],
        scannedAt: {},
        deviceId: request.scanId,
      },
      response: {
        outcome: 'INACTIVE_ID',
        scannedAt: false,
        person,
        attendanceAction: 'ENTRY',
      },
      token: 'synthetic-token',
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues.length).toBeGreaterThan(1);
    }
  });
});

describe('Unknown barcode handling', () => {
  it.each(['invalid', 'UNKNOWN-123', 'UNREGISTERED-001', '0000000000'])(
    'accepts structurally valid unknown barcode %s',
    (barcode) => {
      const candidate = {
        request: {
          ...request,
          barcode,
        },
        response: {
          outcome: 'INVALID_ID',
          scannedAt,
        },
      };

      expect(KioskScanRequestSchema.safeParse(candidate.request).success).toBe(true);

      expect(KioskScanExchangeSchema.parse(candidate)).toEqual(candidate);
    },
  );
});
