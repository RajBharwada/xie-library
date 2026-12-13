import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  KioskDeviceIdSchema,
  KioskDeviceIdentitySchema,
  KioskDeviceMeResponseSchema,
  KioskDeviceNameSchema,
  KioskDeviceProfileSchema,
  KioskDeviceTokenSchema,
  UuidSchema,
} from '../../src/index.js';

const DEVICE_ID = '550e8400-e29b-41d4-a716-446655440000';

const DEVICE = {
  deviceId: DEVICE_ID,
  deviceName: 'Library Entrance Kiosk',
};

const CREATED_AT = '2026-12-12T04:30:00.000Z';

const PROFILE = {
  ...DEVICE,
  isActive: true,
  lastSeen: null,
  createdAt: CREATED_AT,
};

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const CANONICAL_FINAL_CHARACTERS = 'AEIMQUYcgkosw048';

describe('KioskDeviceIdSchema', () => {
  it('reuses the canonical UUID primitive', () => {
    expect(KioskDeviceIdSchema).toBe(UuidSchema);
  });

  it.each([DEVICE_ID, DEVICE_ID.toUpperCase(), '550e8400-e29b-41d4-a716-446655440001'])(
    'accepts a valid UUID: %s',
    (value) => {
      expect(KioskDeviceIdSchema.safeParse(value).success).toBe(true);
    },
  );

  it.each([
    '',
    'invalid',
    'test-kiosk',
    '550e8400-e29b-41d4-a716',
    '550e8400-e29b-41d4-a716-44665544000g',
    ` ${DEVICE_ID}`,
    `${DEVICE_ID} `,
    null,
    undefined,
    123,
    true,
    {},
    [],
  ])('rejects malformed device identifiers: %j', (value) => {
    expect(KioskDeviceIdSchema.safeParse(value).success).toBe(false);
  });
});

describe('KioskDeviceNameSchema', () => {
  it.each([
    ['Library Kiosk', 'Library Kiosk'],
    ['  Library Kiosk  ', 'Library Kiosk'],
    ['\tLibrary Kiosk\n', 'Library Kiosk'],
    ['Kiosk 01', 'Kiosk 01'],
    ['प्रवेश कियोस्क', 'प्रवेश कियोस्क'],
    ['ગ્રંથાલય', 'ગ્રંથાલય'],
    ['図書館', '図書館'],
    ['Bibliothèque', 'Bibliothèque'],
    ['😀', '😀'],
    ['A😀B', 'A😀B'],
    ['e\u0301', 'e\u0301'],
  ])('normalizes a valid device name: %s', (input, expected) => {
    expect(KioskDeviceNameSchema.parse(input)).toBe(expected);
  });

  const validBoundaries = [
    'a',
    'a'.repeat(127),
    'a'.repeat(128),
    '😀'.repeat(127),
    '😀'.repeat(128),
    'a'.repeat(127) + '😀',
    '  ' + 'a'.repeat(128) + '  ',
    'é'.repeat(128),
    '界'.repeat(128),
    'e\u0301'.repeat(64),
  ];

  it.each(validBoundaries.map((value) => ({ value })))(
    'accepts a valid Unicode length boundary',
    ({ value }) => {
      expect(KioskDeviceNameSchema.safeParse(value).success).toBe(true);
    },
  );

  const invalidNames = [
    '',
    ' ',
    '\t',
    '\n',
    '\r\n',
    '\u00A0',
    '\u3000',
    'a'.repeat(129),
    '😀'.repeat(129),
    'a'.repeat(128) + '😀',
    'e\u0301'.repeat(65),
    '\u0000',
    'Kiosk\u0000',
    '\u0000Kiosk',
    'Ki\u0000osk',
    '\uD800',
    '\uDBFF',
    '\uDC00',
    '\uDFFF',
    'Kiosk\uD800',
    '\uDC00Kiosk',
    '\uD800A\uDC00',
    null,
    undefined,
    123,
    false,
    {},
    [],
  ];

  it.each(invalidNames.map((value) => ({ value })))(
    'rejects an invalid device name',
    ({ value }) => {
      expect(KioskDeviceNameSchema.safeParse(value).success).toBe(false);
    },
  );

  it('preserves internal whitespace', () => {
    expect(KioskDeviceNameSchema.parse('Library  Kiosk')).toBe('Library  Kiosk');
  });

  it('does not silently normalize Unicode composition', () => {
    expect(KioskDeviceNameSchema.parse('e\u0301')).toBe('e\u0301');
  });
});

describe('KioskDeviceTokenSchema', () => {
  it.each(
    Array.from(BASE64URL_ALPHABET).map((character) => ({
      character,
      expected: CANONICAL_FINAL_CHARACTERS.includes(character),
    })),
  )('validates canonical final character $character', ({ character, expected }) => {
    const candidate = 'A'.repeat(42) + character;

    expect(KioskDeviceTokenSchema.safeParse(candidate).success).toBe(expected);
  });

  it.each(
    Array.from(BASE64URL_ALPHABET).map((character) => ({
      character,
    })),
  )('accepts Base64URL character $character in a non-final position', ({ character }) => {
    const candidate = character + 'A'.repeat(42);

    expect(KioskDeviceTokenSchema.safeParse(candidate).success).toBe(true);
  });

  it.each(
    Array.from({ length: 65 }, (_, length) => ({
      length,
      expected: length === 43,
    })),
  )('validates credential length $length', ({ length, expected }) => {
    expect(KioskDeviceTokenSchema.safeParse('A'.repeat(length)).success).toBe(expected);
  });

  const malformedCredentials = [
    'A'.repeat(43) + '=',
    'A'.repeat(43) + '==',
    ' ' + 'A'.repeat(43),
    'A'.repeat(43) + ' ',
    'A'.repeat(43) + '\n',
    'A'.repeat(43) + '\r',
    'A'.repeat(43) + '\r\n',
    'A'.repeat(42) + '\n',
    '+' + 'A'.repeat(42),
    '/' + 'A'.repeat(42),
    '=' + 'A'.repeat(42),
    '.' + 'A'.repeat(42),
    '\u0000' + 'A'.repeat(42),
    'é' + 'A'.repeat(42),
    '😀' + 'A'.repeat(42),
    null,
    undefined,
    123,
    true,
    {},
    [],
  ];

  it.each(malformedCredentials.map((value) => ({ value })))(
    'rejects malformed credential representation',
    ({ value }) => {
      expect(KioskDeviceTokenSchema.safeParse(value).success).toBe(false);
    },
  );

  it.each(Array.from({ length: 256 }, (_, seed) => ({ seed })))(
    'accepts deterministic 32-byte fixture $seed',
    ({ seed }) => {
      const bytes = createHash('sha256').update(`device-contract-test-${seed}`).digest();

      const candidate = bytes.toString('base64url');

      expect(KioskDeviceTokenSchema.parse(candidate)).toBe(candidate);
    },
  );

  it('validates representation rather than credential entropy', () => {
    expect(KioskDeviceTokenSchema.safeParse('A'.repeat(43)).success).toBe(true);
  });
});

describe('KioskDeviceIdentitySchema', () => {
  it('accepts a valid identity', () => {
    expect(KioskDeviceIdentitySchema.parse(DEVICE)).toEqual(DEVICE);
  });

  it('normalizes the device name', () => {
    expect(
      KioskDeviceIdentitySchema.parse({
        ...DEVICE,
        deviceName: '  Library Entrance Kiosk  ',
      }),
    ).toEqual(DEVICE);
  });

  it.each([
    {},
    { deviceId: DEVICE_ID },
    { deviceName: DEVICE.deviceName },
    { ...DEVICE, deviceId: 'invalid' },
    { ...DEVICE, deviceName: '' },
    { ...DEVICE, deviceName: null },
    { ...DEVICE, deviceId: null },
    { ...DEVICE, unexpected: true },
  ])('rejects invalid identity objects: %j', (value) => {
    expect(KioskDeviceIdentitySchema.safeParse(value).success).toBe(false);
  });
});

describe('KioskDeviceMeResponseSchema', () => {
  it('accepts the minimal authenticated device response', () => {
    expect(KioskDeviceMeResponseSchema.parse({ device: DEVICE })).toEqual({ device: DEVICE });
  });

  it.each([
    {},
    { device: null },
    { device: {} },
    DEVICE,
    { device: DEVICE, unexpected: true },
    { device: { ...DEVICE, unexpected: true } },
  ])('rejects invalid identity responses: %j', (value) => {
    expect(KioskDeviceMeResponseSchema.safeParse(value).success).toBe(false);
  });
});

describe('KioskDeviceProfileSchema', () => {
  it.each([true, false])('accepts a profile with isActive=%s', (isActive) => {
    const value = { ...PROFILE, isActive };

    expect(KioskDeviceProfileSchema.parse(value)).toEqual(value);
  });

  it('accepts a device that has never authenticated', () => {
    expect(KioskDeviceProfileSchema.parse(PROFILE).lastSeen).toBeNull();
  });

  const timestampCases = [
    {
      createdAt: CREATED_AT,
      lastSeen: CREATED_AT,
      expected: true,
    },
    {
      createdAt: CREATED_AT,
      lastSeen: '2026-12-12T04:30:01Z',
      expected: true,
    },
    {
      createdAt: CREATED_AT,
      lastSeen: '2026-12-12T04:29:59.999Z',
      expected: false,
    },
    {
      createdAt: '2026-12-12T04:30:00.0001Z',
      lastSeen: '2026-12-12T04:30:00.0002Z',
      expected: true,
    },
    {
      createdAt: '2026-12-12T04:30:00.0002Z',
      lastSeen: '2026-12-12T04:30:00.0001Z',
      expected: false,
    },
    {
      createdAt: '2026-12-12T04:30:00.1Z',
      lastSeen: '2026-12-12T04:30:00.100000Z',
      expected: true,
    },
    {
      createdAt: '2026-12-12T04:30:00.100000Z',
      lastSeen: '2026-12-12T04:30:00.1Z',
      expected: true,
    },
    {
      createdAt: '2026-12-12T23:59:59.999999Z',
      lastSeen: '2026-12-13T00:00:00Z',
      expected: true,
    },
    {
      createdAt: '2026-12-13T00:00:00Z',
      lastSeen: '2026-12-12T23:59:59.999999Z',
      expected: false,
    },
  ];

  it.each(timestampCases)(
    'validates timestamp ordering: $createdAt / $lastSeen',
    ({ createdAt, lastSeen, expected }) => {
      expect(
        KioskDeviceProfileSchema.safeParse({
          ...PROFILE,
          createdAt,
          lastSeen,
        }).success,
      ).toBe(expected);
    },
  );

  it('reports reversed timestamp ordering at lastSeen', () => {
    const result = KioskDeviceProfileSchema.safeParse({
      ...PROFILE,
      lastSeen: '2026-12-11T04:30:00Z',
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ['lastSeen'],
          }),
        ]),
      );
    }
  });

  const invalidProfiles = [
    { ...PROFILE, isActive: 'true' },
    { ...PROFILE, isActive: 1 },
    { ...PROFILE, isActive: null },
    { ...PROFILE, createdAt: null },
    { ...PROFILE, createdAt: 'invalid' },
    { ...PROFILE, createdAt: '2026-12-12' },
    { ...PROFILE, createdAt: '2026-12-12T04:30:00+00:00' },
    { ...PROFILE, lastSeen: 'invalid' },
    { ...PROFILE, lastSeen: 123 },
    { ...PROFILE, lastSeen: false },
    { ...PROFILE, unexpected: true },
  ];

  it.each(invalidProfiles.map((value) => ({ value })))(
    'rejects malformed profile fields',
    ({ value }) => {
      expect(KioskDeviceProfileSchema.safeParse(value).success).toBe(false);
    },
  );

  it.each(Object.keys(PROFILE))('requires profile field %s', (field) => {
    const value = Object.fromEntries(Object.entries(PROFILE).filter(([key]) => key !== field));

    expect(KioskDeviceProfileSchema.safeParse(value).success).toBe(false);
  });
});
