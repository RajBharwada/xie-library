import { describe, expect, it } from 'vitest';

import {
  KioskDeviceIdSchema,
  KioskDeviceIdentitySchema,
  KioskDeviceMeResponseSchema,
  KioskDeviceNameSchema,
  KioskDeviceProfileSchema,
  KioskDeviceTokenSchema,
  KioskScanRequestSchema,
  KioskScanExchangeSchema,
} from '../../src/index.js';

const DEVICE_A = {
  deviceId: '550e8400-e29b-41d4-a716-446655440000',
  deviceName: 'Library Entrance',
};

const DEVICE_B = {
  deviceId: '550e8400-e29b-41d4-a716-446655440001',
  deviceName: 'Library Exit',
};

const CREATED_AT = '2026-12-12T04:30:00Z';

const PROFILE = {
  ...DEVICE_A,
  isActive: true,
  lastSeen: null,
  createdAt: CREATED_AT,
};

const SCAN = {
  scanId: '550e8400-e29b-41d4-a716-446655440002',
  barcode: 'TEST-STUDENT-001',
  scannedAt: CREATED_AT,
};

const SCHEMAS = [
  ['deviceId', KioskDeviceIdSchema],
  ['deviceName', KioskDeviceNameSchema],
  ['deviceToken', KioskDeviceTokenSchema],
  ['deviceIdentity', KioskDeviceIdentitySchema],
  ['deviceMeResponse', KioskDeviceMeResponseSchema],
  ['deviceProfile', KioskDeviceProfileSchema],
] as const;

const MALFORMED_INPUTS: readonly unknown[] = [
  undefined,
  null,
  true,
  false,
  0,
  1,
  -1,
  1.5,
  NaN,
  Infinity,
  -Infinity,
  0n,
  1n,
  Symbol('synthetic'),
  '',
  ' ',
  '\n',
  '\u0000',
  '\uD800',
  [],
  [null],
  [undefined],
  [1, 2, 3],
  {},
  { unexpected: true },
  { deviceId: null },
  { deviceName: null },
  new Date(0),
  new Date(NaN),
  new Map(),
  new Set(),
  /test/,
  () => undefined,
  new Uint8Array([1, 2, 3]),
  Object.create(null),
];

describe('Device schema malformed-input robustness', () => {
  const cases = SCHEMAS.flatMap(([name, schema]) =>
    MALFORMED_INPUTS.map((value, index) => ({
      name,
      schema,
      value,
      index,
    })),
  );

  it.each(cases)('$name handles malformed input $index without throwing', ({ schema, value }) => {
    const result = schema.safeParse(value);

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues.length).toBeGreaterThan(0);
    }
  });
});

describe('Device object field mutations', () => {
  const invalidIdentifiers: readonly unknown[] = [
    undefined,
    null,
    '',
    'invalid',
    0,
    true,
    [],
    {},
    ' ' + DEVICE_A.deviceId,
    DEVICE_A.deviceId + '\n',
  ];

  const invalidNames: readonly unknown[] = [
    undefined,
    null,
    '',
    ' ',
    '\u0000',
    '\uD800',
    'a'.repeat(129),
    '😀'.repeat(129),
    0,
    false,
    [],
    {},
  ];

  const invalidTimestamps: readonly unknown[] = [
    undefined,
    '',
    'invalid',
    '2026-12-12',
    '2026-12-12T04:30Z',
    '2026-12-12T04:30:00',
    '2026-12-12T04:30:00+00:00',
    '2026-02-30T04:30:00Z',
    '2026-12-12T25:30:00Z',
    '2026-12-12T04:30:00Z\n',
    0,
    false,
    [],
    {},
  ];

  const identityMutations = [
    ...invalidIdentifiers.map((value) => ({
      field: 'deviceId',
      value,
    })),
    ...invalidNames.map((value) => ({
      field: 'deviceName',
      value,
    })),
  ];

  it.each(
    identityMutations.map((mutation, index) => ({
      ...mutation,
      index,
    })),
  )('rejects identity mutation $field/$index', ({ field, value }) => {
    const candidate = {
      ...DEVICE_A,
      [field]: value,
    };

    expect(KioskDeviceIdentitySchema.safeParse(candidate).success).toBe(false);

    expect(
      KioskDeviceMeResponseSchema.safeParse({
        device: candidate,
      }).success,
    ).toBe(false);

    expect(
      KioskDeviceProfileSchema.safeParse({
        ...PROFILE,
        [field]: value,
      }).success,
    ).toBe(false);
  });

  const profileMutations = [
    ...invalidTimestamps.map((value) => ({
      field: 'createdAt',
      value,
    })),
    ...invalidTimestamps.map((value) => ({
      field: 'lastSeen',
      value,
    })),
    { field: 'createdAt', value: null },
    ...[undefined, null, 0, 1, 'true', 'false', [], {}].map((value) => ({
      field: 'isActive',
      value,
    })),
  ];

  it.each(
    profileMutations.map((mutation, index) => ({
      ...mutation,
      index,
    })),
  )('rejects profile mutation $field/$index', ({ field, value }) => {
    const result = KioskDeviceProfileSchema.safeParse({
      ...PROFILE,
      [field]: value,
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues.length).toBeGreaterThan(0);
    }
  });

  it('accepts null lastSeen without accepting null createdAt', () => {
    expect(KioskDeviceProfileSchema.safeParse(PROFILE).success).toBe(true);

    expect(
      KioskDeviceProfileSchema.safeParse({
        ...PROFILE,
        createdAt: null,
      }).success,
    ).toBe(false);
  });
});

describe('Combined malformed device fields', () => {
  const invalidIds = [undefined, null, '', 'invalid', 123, {}];

  const invalidNames = [undefined, null, '', '\u0000', '\uD800', '😀'.repeat(129)];

  const invalidDates = [undefined, null, '', 'invalid', '2026-02-30T04:30:00Z', 123];

  const combinations = invalidIds.flatMap((deviceId, idIndex) =>
    invalidNames.flatMap((deviceName, nameIndex) =>
      invalidDates.map((createdAt, dateIndex) => ({
        deviceId,
        deviceName,
        createdAt,
        idIndex,
        nameIndex,
        dateIndex,
      })),
    ),
  );

  it.each(combinations)(
    'rejects combined mutation $idIndex/$nameIndex/$dateIndex',
    ({ deviceId, deviceName, createdAt }) => {
      const result = KioskDeviceProfileSchema.safeParse({
        ...PROFILE,
        deviceId,
        deviceName,
        createdAt,
        lastSeen: 'invalid',
      });

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.issues.length).toBeGreaterThan(0);
      }
    },
  );
});

describe('Device timestamp precision', () => {
  const precisionCases = [
    ['0', '00', true],
    ['1', '100000', true],
    ['100000', '1', true],
    ['000001', '000002', true],
    ['000002', '000001', false],
    ['123456789', '123456790', true],
    ['123456790', '123456789', false],
    ['999999999', '999999998', false],
    ['0000000000000001', '0000000000000002', true],
    ['0000000000000002', '0000000000000001', false],
  ] as const;

  it.each(precisionCases)(
    'compares fractional seconds %s and %s',
    (createdFraction, lastSeenFraction, expected) => {
      const result = KioskDeviceProfileSchema.safeParse({
        ...PROFILE,
        createdAt: `2026-12-12T04:30:00.${createdFraction}Z`,
        lastSeen: `2026-12-12T04:30:00.${lastSeenFraction}Z`,
      });

      expect(result.success).toBe(expected);
    },
  );

  it('reports a reversed timestamp at the correct field', () => {
    const result = KioskDeviceProfileSchema.safeParse({
      ...PROFILE,
      createdAt: '2026-12-12T04:30:00.000002Z',
      lastSeen: '2026-12-12T04:30:00.000001Z',
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'custom',
            path: ['lastSeen'],
          }),
        ]),
      );
    }
  });
});

describe('Device identity representation boundaries', () => {
  it('preserves a device identifier when its name changes', () => {
    const before = KioskDeviceIdentitySchema.parse(DEVICE_A);

    const after = KioskDeviceIdentitySchema.parse({
      ...DEVICE_A,
      deviceName: 'Renamed Library Entrance',
    });

    expect(after.deviceId).toBe(before.deviceId);
    expect(after.deviceName).not.toBe(before.deviceName);
  });

  it('allows distinct devices to have the same display name', () => {
    const first = KioskDeviceIdentitySchema.parse(DEVICE_A);

    const second = KioskDeviceIdentitySchema.parse({
      ...DEVICE_B,
      deviceName: DEVICE_A.deviceName,
    });

    expect(first.deviceName).toBe(second.deviceName);
    expect(first.deviceId).not.toBe(second.deviceId);
  });

  it('keeps identity independent of credential representation', () => {
    const oldToken = KioskDeviceTokenSchema.parse('A'.repeat(43));

    const newToken = KioskDeviceTokenSchema.parse('B'.repeat(42) + 'A');

    expect(oldToken).not.toBe(newToken);

    const identity = KioskDeviceIdentitySchema.parse(DEVICE_A);

    expect(identity).toEqual(DEVICE_A);
    expect(Object.keys(identity).sort()).toEqual(['deviceId', 'deviceName']);
  });

  it('represents inactive devices in administrative profiles', () => {
    const inactive = KioskDeviceProfileSchema.parse({
      ...PROFILE,
      isActive: false,
    });

    expect(inactive.isActive).toBe(false);
    expect(inactive.deviceId).toBe(DEVICE_A.deviceId);
  });

  it('requires explicit projection from profile to identity', () => {
    expect(KioskDeviceIdentitySchema.safeParse(PROFILE).success).toBe(false);

    const identity = KioskDeviceIdentitySchema.parse({
      deviceId: PROFILE.deviceId,
      deviceName: PROFILE.deviceName,
    });

    expect(identity).toEqual(DEVICE_A);
  });

  it('reports nested identity errors at the nested field', () => {
    const result = KioskDeviceMeResponseSchema.safeParse({
      device: {
        ...DEVICE_A,
        deviceId: 'invalid',
      },
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ['device', 'deviceId'],
          }),
        ]),
      );
    }
  });
});

describe('Device identity and attendance contract boundaries', () => {
  it('keeps device identity outside the scan request', () => {
    const identity = KioskDeviceIdentitySchema.parse(DEVICE_A);
    const scan = KioskScanRequestSchema.parse(SCAN);

    expect(identity.deviceId).not.toBe(scan.scanId);

    expect(
      KioskScanRequestSchema.safeParse({
        ...scan,
        deviceId: identity.deviceId,
      }).success,
    ).toBe(false);
  });

  it('does not confuse a device identity with a scan request', () => {
    expect(KioskScanRequestSchema.safeParse(DEVICE_A).success).toBe(false);

    expect(KioskDeviceIdentitySchema.safeParse(SCAN).success).toBe(false);
  });

  it('accepts an attendance exchange without device metadata', () => {
    const exchange = {
      request: SCAN,
      response: {
        outcome: 'INVALID_ID',
        scannedAt: SCAN.scannedAt,
      },
    };

    expect(KioskScanExchangeSchema.safeParse(exchange).success).toBe(true);

    expect(
      KioskScanExchangeSchema.safeParse({
        ...exchange,
        device: DEVICE_A,
      }).success,
    ).toBe(false);
  });

  it('preserves the original scan payload during validation', () => {
    const original = KioskScanRequestSchema.parse(SCAN);

    const replay = KioskScanRequestSchema.parse({
      ...original,
    });

    expect(replay).toEqual(original);
  });
});
