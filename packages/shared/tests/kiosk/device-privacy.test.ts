import { describe, expect, it } from 'vitest';

import {
  KioskDeviceIdentitySchema,
  KioskDeviceMeResponseSchema,
  KioskDeviceProfileSchema,
  KioskScanRequestSchema,
  KioskScanResponseSchema,
} from '../../src/index.js';

const DEVICE = {
  deviceId: '550e8400-e29b-41d4-a716-446655440000',
  deviceName: 'Library Entrance Kiosk',
};

const PROFILE = {
  ...DEVICE,
  isActive: true,
  lastSeen: null,
  createdAt: '2026-12-12T04:30:00Z',
};

const SCAN = {
  scanId: '550e8400-e29b-41d4-a716-446655440001',
  barcode: 'TEST-STUDENT-001',
  scannedAt: '2026-12-12T04:30:00Z',
};

const SECRET_FIELDS = [
  'token',
  'tokenHash',
  'token_hash',
  'deviceToken',
  'deviceCredential',
  'credential',
  'credentialHash',
  'kioskToken',
  'x-kiosk-token',
  'authorization',
  'Authorization',
  'password',
  'passwordHash',
  'secret',
  'apiKey',
  'privateKey',
  'sessionId',
  'sessionIdHash',
  'sessionToken',
  'refreshToken',
  'accessToken',
  'cookie',
  'cookies',
  'otp',
  'otpCode',
  'totpCode',
  'totpSecret',
  'recoveryCode',
];

const PRIVATE_FIELDS = [
  'staff',
  'staffId',
  'email',
  'role',
  'roles',
  'permissions',
  'student',
  'studentId',
  'xieId',
  'barcode',
  'person',
  'fullName',
  'firstName',
  'department',
  'year',
  'division',
  'attendance',
  'visits',
];

const forbiddenFields = [...SECRET_FIELDS, ...PRIVATE_FIELDS];

const SENSITIVE_FIXTURE = 'synthetic-sensitive-test-value';

describe('Device identity privacy', () => {
  it.each(forbiddenFields)('rejects forbidden identity field %s', (field) => {
    expect(
      KioskDeviceIdentitySchema.safeParse({
        ...DEVICE,
        [field]: SENSITIVE_FIXTURE,
      }).success,
    ).toBe(false);
  });

  it('exposes exactly the intended identity fields', () => {
    const value = KioskDeviceIdentitySchema.parse(DEVICE);

    expect(Object.keys(value).sort()).toEqual(['deviceId', 'deviceName']);
  });

  it.each(['isActive', 'lastSeen', 'createdAt'])(
    'rejects administrative metadata in identity: %s',
    (field) => {
      expect(
        KioskDeviceIdentitySchema.safeParse({
          ...DEVICE,
          [field]: true,
        }).success,
      ).toBe(false);
    },
  );
});

describe('Authenticated device response privacy', () => {
  it.each(forbiddenFields)('rejects forbidden top-level response field %s', (field) => {
    expect(
      KioskDeviceMeResponseSchema.safeParse({
        device: DEVICE,
        [field]: SENSITIVE_FIXTURE,
      }).success,
    ).toBe(false);
  });

  it.each(forbiddenFields)('rejects forbidden nested response field %s', (field) => {
    expect(
      KioskDeviceMeResponseSchema.safeParse({
        device: {
          ...DEVICE,
          [field]: SENSITIVE_FIXTURE,
        },
      }).success,
    ).toBe(false);
  });

  it('does not accept the administrative profile as current identity', () => {
    expect(
      KioskDeviceMeResponseSchema.safeParse({
        device: PROFILE,
      }).success,
    ).toBe(false);
  });

  it('exposes exactly one top-level response field', () => {
    const value = KioskDeviceMeResponseSchema.parse({
      device: DEVICE,
    });

    expect(Object.keys(value)).toEqual(['device']);

    expect(Object.keys(value.device).sort()).toEqual(['deviceId', 'deviceName']);
  });
});

describe('Administrative device profile privacy', () => {
  it.each(forbiddenFields)('rejects forbidden administrative profile field %s', (field) => {
    expect(
      KioskDeviceProfileSchema.safeParse({
        ...PROFILE,
        [field]: SENSITIVE_FIXTURE,
      }).success,
    ).toBe(false);
  });

  it('exposes exactly the approved profile fields', () => {
    const value = KioskDeviceProfileSchema.parse(PROFILE);

    expect(Object.keys(value).sort()).toEqual([
      'createdAt',
      'deviceId',
      'deviceName',
      'isActive',
      'lastSeen',
    ]);
  });

  it('rejects a raw database record containing its credential hash', () => {
    expect(
      KioskDeviceProfileSchema.safeParse({
        id: DEVICE.deviceId,
        name: DEVICE.deviceName,
        tokenHash: 'a'.repeat(64),
        isActive: true,
        lastSeen: null,
        createdAt: PROFILE.createdAt,
      }).success,
    ).toBe(false);
  });
});

describe('Device ownership and scan payload separation', () => {
  const ownershipFields = [
    'deviceId',
    'device_id',
    'deviceName',
    'ownerId',
    'ownerDeviceId',
    'queueOwner',
    'queueOwnerId',
    'device',
    'auth',
    'authContext',
  ];

  it.each(ownershipFields)('rejects client-supplied ownership field %s', (field) => {
    expect(
      KioskScanRequestSchema.safeParse({
        ...SCAN,
        [field]: DEVICE.deviceId,
      }).success,
    ).toBe(false);
  });

  it.each(SECRET_FIELDS)('rejects credential field %s in a scan request', (field) => {
    expect(
      KioskScanRequestSchema.safeParse({
        ...SCAN,
        [field]: SENSITIVE_FIXTURE,
      }).success,
    ).toBe(false);
  });

  it('keeps a valid scan request independent of device identity', () => {
    expect(KioskScanRequestSchema.parse(SCAN)).toEqual(SCAN);

    expect(Object.keys(KioskScanRequestSchema.parse(SCAN)).sort()).toEqual([
      'barcode',
      'scanId',
      'scannedAt',
    ]);
  });
});

describe('Device credentials in attendance responses', () => {
  const responses = [
    {
      outcome: 'WELCOME',
      attendanceAction: 'ENTRY',
      person: {
        firstName: 'Test',
        department: 'Computer Engineering',
      },
      scannedAt: SCAN.scannedAt,
    },
    {
      outcome: 'GOODBYE',
      attendanceAction: 'EXIT',
      person: {
        firstName: 'Test',
        department: 'Computer Engineering',
      },
      scannedAt: SCAN.scannedAt,
    },
    {
      outcome: 'ALREADY_LOGGED',
      person: {
        firstName: 'Test',
        department: 'Computer Engineering',
      },
      scannedAt: SCAN.scannedAt,
    },
    {
      outcome: 'INVALID_ID',
      scannedAt: SCAN.scannedAt,
    },
    {
      outcome: 'INACTIVE_ID',
      scannedAt: SCAN.scannedAt,
    },
  ];

  it.each(responses)('accepts the original $outcome response fixture', (response) => {
    expect(KioskScanResponseSchema.safeParse(response).success).toBe(true);
  });

  const responseCases = responses.flatMap((response) =>
    [...SECRET_FIELDS, 'deviceId', 'ownerDeviceId', 'device'].map((field) => ({
      response,
      field,
      outcome: response.outcome,
    })),
  );

  it.each(responseCases)('rejects $field in $outcome response', ({ response, field }) => {
    expect(
      KioskScanResponseSchema.safeParse({
        ...response,
        [field]: SENSITIVE_FIXTURE,
      }).success,
    ).toBe(false);
  });
});
