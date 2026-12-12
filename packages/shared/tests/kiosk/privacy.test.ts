import { describe, expect, it } from 'vitest';

import {
  KioskDisplayPersonSchema,
  KioskScanRequestSchema,
  KioskScanResponseSchema,
} from '../../src/index.js';

import type { KioskScanRequest, KioskScanResponse } from '../../src/index.js';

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

const forbiddenRequestFields: Record<string, unknown> = {
  deviceId: request.scanId,
  device_id: request.scanId,
  kioskId: request.scanId,
  token: 'synthetic-token',
  tokenHash: 'synthetic-hash',
  apiKey: 'synthetic-key',
  authorization: 'Bearer synthetic-token',
  credential: 'synthetic-credential',
  scanMode: 'entry_exit',
  mode: 'ENTRY_EXIT',
  attendanceAction: 'ENTRY',
  outcome: 'WELCOME',
  person,
  xieId: 'XIE001',
  receivedAt: scannedAt,
  processedAt: scannedAt,
  requestHash: 'synthetic-hash',
  isAdmin: true,
  role: 'admin',
};

const forbiddenPersonFields: Record<string, unknown> = {
  xieId: 'XIE001',
  id: 'XIE001',
  barcode: 'STUDENT-001',
  fullName: 'Synthetic Student',
  lastName: 'Student',
  year: 2,
  division: 'A',
  designation: 'Professor',
  personType: 'student',
  isActive: true,
  email: 'synthetic@example.invalid',
  phone: '0000000000',
  address: 'Synthetic address',
  password: 'synthetic-password',
  token: 'synthetic-token',
  tokenHash: 'synthetic-hash',
  deviceId: request.scanId,
  visits: [],
  profile: {},
};

const forbiddenResponseFields: Record<string, unknown> = {
  deviceId: request.scanId,
  device_id: request.scanId,
  scanId: request.scanId,
  barcode: request.barcode,
  xieId: 'XIE001',
  fullName: 'Synthetic Student',
  token: 'synthetic-token',
  tokenHash: 'synthetic-hash',
  apiKey: 'synthetic-key',
  credential: 'synthetic-credential',
  receivedAt: scannedAt,
  processedAt: scannedAt,
  requestHash: 'synthetic-hash',
  visitId: '1',
  internalError: 'Synthetic internal error',
  stack: 'Synthetic stack trace',
  debug: {},
};

const personResponses = responses.filter((response) => 'person' in response);

const privateOutcomes = ['INVALID_ID', 'INACTIVE_ID'] as const;

describe('Kiosk request trust boundary', () => {
  it.each(Object.entries(forbiddenRequestFields))('rejects client-supplied %s', (field, value) => {
    expect(
      KioskScanRequestSchema.safeParse({
        ...request,
        [field]: value,
      }).success,
    ).toBe(false);
  });

  it.each(Object.keys(forbiddenRequestFields))(
    'rejects forbidden request key %s even when undefined',
    (field) => {
      expect(
        KioskScanRequestSchema.safeParse({
          ...request,
          [field]: undefined,
        }).success,
      ).toBe(false);
    },
  );

  it('rejects multiple forbidden fields together', () => {
    expect(
      KioskScanRequestSchema.safeParse({
        ...request,
        ...forbiddenRequestFields,
      }).success,
    ).toBe(false);
  });

  it('returns a structured unknown-key validation issue', () => {
    const result = KioskScanRequestSchema.safeParse({
      ...request,
      deviceId: request.scanId,
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'unrecognized_keys',
            keys: expect.arrayContaining(['deviceId']),
          }),
        ]),
      );
    }
  });
});

describe('Kiosk display person data minimization', () => {
  it.each(Object.entries(forbiddenPersonFields))(
    'rejects additional person field %s',
    (field, value) => {
      expect(
        KioskDisplayPersonSchema.safeParse({
          ...person,
          [field]: value,
        }).success,
      ).toBe(false);
    },
  );

  it.each(Object.keys(forbiddenPersonFields))(
    'rejects additional person key %s even when undefined',
    (field) => {
      expect(
        KioskDisplayPersonSchema.safeParse({
          ...person,
          [field]: undefined,
        }).success,
      ).toBe(false);
    },
  );

  it('exposes only the two permitted display fields', () => {
    expect(Object.keys(KioskDisplayPersonSchema.parse(person)).sort()).toEqual([
      'department',
      'firstName',
    ]);
  });

  const nestedCases = personResponses.flatMap((response) =>
    Object.entries(forbiddenPersonFields).map(([field, value]) => ({
      response,
      field,
      value,
    })),
  );

  it.each(nestedCases)(
    'rejects $field inside $response.outcome person',
    ({ response, field, value }) => {
      expect(
        KioskScanResponseSchema.safeParse({
          ...response,
          person: {
            ...person,
            [field]: value,
          },
        }).success,
      ).toBe(false);
    },
  );

  it('reports nested person privacy violations at the correct path', () => {
    const result = KioskScanResponseSchema.safeParse({
      outcome: 'WELCOME',
      attendanceAction: 'ENTRY',
      scannedAt,
      person: {
        ...person,
        xieId: 'XIE001',
      },
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'unrecognized_keys',
            path: ['person'],
            keys: expect.arrayContaining(['xieId']),
          }),
        ]),
      );
    }
  });
});

describe('Invalid and inactive identifier privacy', () => {
  const personPayloads: unknown[] = [
    person,
    {
      ...person,
      xieId: 'XIE001',
    },
    {},
    [],
    null,
    undefined,
    false,
    '',
    'Synthetic Student',
  ];

  const disclosureCases = privateOutcomes.flatMap((outcome) =>
    personPayloads.map((payload) => ({
      outcome,
      payload,
    })),
  );

  it.each(disclosureCases)(
    'rejects person property for $outcome, case %#',
    ({ outcome, payload }) => {
      expect(
        KioskScanResponseSchema.safeParse({
          outcome,
          scannedAt,
          person: payload,
        }).success,
      ).toBe(false);
    },
  );

  it.each(privateOutcomes)('exposes only outcome and timestamp for %s', (outcome) => {
    const result = KioskScanResponseSchema.parse({
      outcome,
      scannedAt,
    });

    expect(Object.keys(result).sort()).toEqual(['outcome', 'scannedAt']);
  });

  it.each(privateOutcomes)('rejects direct person information for %s', (outcome) => {
    expect(
      KioskScanResponseSchema.safeParse({
        outcome,
        scannedAt,
        firstName: person.firstName,
        department: person.department,
      }).success,
    ).toBe(false);
  });
});

describe('Kiosk response strictness', () => {
  const responseCases = responses.flatMap((response) =>
    Object.entries(forbiddenResponseFields).map(([field, value]) => ({
      response,
      field,
      value,
    })),
  );

  it.each(responseCases)(
    'rejects $field in $response.outcome response',
    ({ response, field, value }) => {
      expect(
        KioskScanResponseSchema.safeParse({
          ...response,
          [field]: value,
        }).success,
      ).toBe(false);
    },
  );

  it.each(responseCases)(
    'rejects undefined $field in $response.outcome response',
    ({ response, field }) => {
      expect(
        KioskScanResponseSchema.safeParse({
          ...response,
          [field]: undefined,
        }).success,
      ).toBe(false);
    },
  );

  it.each(responses.map((response) => ({ response })))(
    'rejects combined unexpected fields for $response.outcome',
    ({ response }) => {
      expect(
        KioskScanResponseSchema.safeParse({
          ...response,
          ...forbiddenResponseFields,
        }).success,
      ).toBe(false);
    },
  );

  it.each(['INVALID_ID', 'INACTIVE_ID', 'ALREADY_LOGGED'] as const)(
    'rejects undefined attendance action for %s',
    (outcome) => {
      const response = responses.find((candidate) => candidate.outcome === outcome);

      expect(response).toBeDefined();

      expect(
        KioskScanResponseSchema.safeParse({
          ...response,
          attendanceAction: undefined,
        }).success,
      ).toBe(false);
    },
  );

  it('remains usable after rejecting privacy violations', () => {
    expect(
      KioskScanResponseSchema.safeParse({
        outcome: 'INACTIVE_ID',
        scannedAt,
        person,
      }).success,
    ).toBe(false);

    expect(
      KioskScanResponseSchema.parse({
        outcome: 'INACTIVE_ID',
        scannedAt,
      }),
    ).toEqual({
      outcome: 'INACTIVE_ID',
      scannedAt,
    });
  });
});
