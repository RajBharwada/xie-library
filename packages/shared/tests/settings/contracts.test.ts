import { describe, expect, it } from 'vitest';

import {
  AttendanceModeSchema,
  ClockTimeSchema,
  DuplicateWindowSecondsSchema,
  KioskSettingsSchema,
  LibrarySettingsSchema,
  SettingsResponseSchema,
  UpdateSettingsExchangeSchema,
  UpdateSettingsRequestSchema,
  UpdateSettingsResponseSchema,
} from '../../src/index.js';

import type {
  KioskSettings,
  LibrarySettings,
  SettingsResponse,
  UpdateSettingsExchange,
  UpdateSettingsRequest,
  UpdateSettingsResponse,
} from '../../src/index.js';

const settings: LibrarySettings = {
  scanMode: 'entry_only',
  duplicateWindowEntryOnlySeconds: 600,
  duplicateWindowEntryExitSeconds: 60,
  closeTime: '16:30',
};

const fields = [
  'scanMode',
  'duplicateWindowEntryOnlySeconds',
  'duplicateWindowEntryExitSeconds',
  'closeTime',
] as const;

const windowFields = [
  'duplicateWindowEntryOnlySeconds',
  'duplicateWindowEntryExitSeconds',
] as const;

const aliases = [
  { name: 'KioskSettingsSchema', schema: KioskSettingsSchema },
  { name: 'SettingsResponseSchema', schema: SettingsResponseSchema },
  { name: 'UpdateSettingsRequestSchema', schema: UpdateSettingsRequestSchema },
  { name: 'UpdateSettingsResponseSchema', schema: UpdateSettingsResponseSchema },
];

describe('LibrarySettingsSchema', () => {
  describe('valid settings', () => {
    it('accepts database initialization values', () => {
      expect(LibrarySettingsSchema.parse(settings)).toEqual(settings);
    });

    it.each(['entry_only', 'entry_exit'] as const)('accepts attendance mode %s', (scanMode) => {
      expect(LibrarySettingsSchema.parse({ ...settings, scanMode }).scanMode).toBe(scanMode);
    });

    for (const field of windowFields) {
      it.each([1, 60, 600, 3600, 86400])(`accepts ${field} value %i`, (value) => {
        expect(
          LibrarySettingsSchema.parse({
            ...settings,
            [field]: value,
          })[field],
        ).toBe(value);
      });
    }

    it.each(['00:00', '00:01', '09:05', '12:00', '16:30', '23:59'])(
      'accepts closing time %s',
      (closeTime) => {
        expect(LibrarySettingsSchema.parse({ ...settings, closeTime }).closeTime).toBe(closeTime);
      },
    );

    it('allows independent duplicate windows', () => {
      const input = {
        ...settings,
        duplicateWindowEntryOnlySeconds: 1,
        duplicateWindowEntryExitSeconds: 86400,
      };

      expect(LibrarySettingsSchema.parse(input)).toEqual(input);
    });

    it('allows equal duplicate windows', () => {
      const input = {
        ...settings,
        duplicateWindowEntryOnlySeconds: 120,
        duplicateWindowEntryExitSeconds: 120,
      };

      expect(LibrarySettingsSchema.parse(input)).toEqual(input);
    });
  });

  describe('invalid attendance modes', () => {
    const invalid = [
      { name: 'uppercase entry only', value: 'ENTRY_ONLY' },
      { name: 'uppercase entry exit', value: 'ENTRY_EXIT' },
      { name: 'unsupported mode', value: 'automatic' },
      { name: 'leading whitespace', value: ' entry_only' },
      { name: 'trailing whitespace', value: 'entry_exit ' },
      { name: 'empty string', value: '' },
      { name: 'null', value: null },
      { name: 'undefined', value: undefined },
      { name: 'number', value: 1 },
      { name: 'boolean', value: true },
      { name: 'object', value: {} },
      { name: 'array', value: [] },
    ];

    it.each(invalid)('rejects $name', ({ value }) => {
      expect(
        LibrarySettingsSchema.safeParse({
          ...settings,
          scanMode: value,
        }).success,
      ).toBe(false);
    });
  });

  describe('invalid duplicate windows', () => {
    const invalid = [
      { name: 'zero', value: 0 },
      { name: 'negative zero', value: -0 },
      { name: 'negative integer', value: -1 },
      { name: 'below minimum fraction', value: 0.5 },
      { name: 'fractional value', value: 60.5 },
      { name: 'above maximum', value: 86401 },
      { name: 'large integer', value: Number.MAX_SAFE_INTEGER },
      { name: 'NaN', value: NaN },
      { name: 'positive infinity', value: Infinity },
      { name: 'negative infinity', value: -Infinity },
      { name: 'numeric string', value: '60' },
      { name: 'empty string', value: '' },
      { name: 'null', value: null },
      { name: 'undefined', value: undefined },
      { name: 'boolean', value: true },
      { name: 'object', value: {} },
      { name: 'empty array', value: [] },
      { name: 'nonempty array', value: [60] },
    ];

    for (const field of windowFields) {
      describe(field, () => {
        it.each(invalid)('rejects $name', ({ value }) => {
          const result = LibrarySettingsSchema.safeParse({
            ...settings,
            [field]: value,
          });

          expect(result.success).toBe(false);

          if (!result.success) {
            expect(result.error.issues).toEqual(
              expect.arrayContaining([expect.objectContaining({ path: [field] })]),
            );
          }
        });
      });
    }
  });

  describe('invalid closing times', () => {
    const invalid = [
      { name: 'hour 24', value: '24:00' },
      { name: 'hour 25', value: '25:00' },
      { name: 'minute 60', value: '16:60' },
      { name: 'minute 99', value: '16:99' },
      { name: 'single-digit hour', value: '4:30' },
      { name: 'single-digit minute', value: '16:3' },
      { name: 'seconds', value: '16:30:00' },
      { name: 'fractional seconds', value: '16:30:00.000' },
      { name: 'UTC suffix', value: '16:30Z' },
      { name: 'offset', value: '16:30+05:30' },
      { name: 'AM PM notation', value: '4:30 PM' },
      { name: 'leading whitespace', value: ' 16:30' },
      { name: 'trailing whitespace', value: '16:30 ' },
      { name: 'trailing newline', value: '16:30\n' },
      { name: 'full timestamp', value: '2026-12-12T16:30:00Z' },
      { name: 'empty string', value: '' },
      { name: 'null', value: null },
      { name: 'undefined', value: undefined },
      { name: 'number', value: 1630 },
      { name: 'boolean', value: false },
      { name: 'object', value: {} },
      { name: 'empty array', value: [] },
    ];

    it.each(invalid)('rejects $name', ({ value }) => {
      expect(
        LibrarySettingsSchema.safeParse({
          ...settings,
          closeTime: value,
        }).success,
      ).toBe(false);
    });
  });

  describe('required fields and strictness', () => {
    it.each(fields)('rejects missing field %s', (field) => {
      const input: Record<string, unknown> = { ...settings };

      delete input[field];

      expect(LibrarySettingsSchema.safeParse(input).success).toBe(false);
    });

    it.each(fields)('rejects explicit undefined for %s', (field) => {
      expect(
        LibrarySettingsSchema.safeParse({
          ...settings,
          [field]: undefined,
        }).success,
      ).toBe(false);
    });

    it.each([
      'deviceId',
      'staffId',
      'role',
      'isAdmin',
      'token',
      'updatedAt',
      'version',
      'revision',
      'timezone',
      'scan_mode',
      'settings',
    ])('rejects unexpected property %s', (field) => {
      expect(
        LibrarySettingsSchema.safeParse({
          ...settings,
          [field]: 'unexpected',
        }).success,
      ).toBe(false);
    });

    const malformed = [
      { name: 'undefined', value: undefined },
      { name: 'null', value: null },
      { name: 'empty object', value: {} },
      { name: 'empty array', value: [] },
      { name: 'array containing settings', value: [settings] },
      { name: 'string', value: 'settings' },
      { name: 'serialized JSON', value: JSON.stringify(settings) },
      { name: 'number', value: 600 },
      { name: 'boolean', value: true },
      { name: 'Date object', value: new Date(0) },
    ];

    it.each(malformed)('rejects malformed $name', ({ value }) => {
      expect(LibrarySettingsSchema.safeParse(value).success).toBe(false);
    });

    it('does not mutate valid input', () => {
      const input = Object.freeze({ ...settings });

      expect(LibrarySettingsSchema.parse(input)).toEqual(settings);
      expect(input).toEqual(settings);
    });

    it('does not normalize invalid input', () => {
      const input = {
        ...settings,
        scanMode: ' ENTRY_ONLY ',
        duplicateWindowEntryOnlySeconds: '600',
      };

      const original = structuredClone(input);

      expect(LibrarySettingsSchema.safeParse(input).success).toBe(false);
      expect(input).toEqual(original);
    });
  });
});

describe('Settings schema compatibility', () => {
  for (const { name, schema } of aliases) {
    describe(name, () => {
      it('references the canonical schema instance', () => {
        expect(schema).toBe(LibrarySettingsSchema);
      });

      it('accepts complete valid settings', () => {
        expect(schema.parse(settings)).toEqual(settings);
      });

      it('rejects incomplete settings', () => {
        expect(schema.safeParse({ scanMode: 'entry_only' }).success).toBe(false);
      });

      it('rejects unknown properties', () => {
        expect(schema.safeParse({ ...settings, role: 'admin' }).success).toBe(false);
      });
    });
  }

  it('reuses the attendance mode schema', () => {
    expect(LibrarySettingsSchema.shape.scanMode).toBe(AttendanceModeSchema);
  });

  it('reuses the entry-only duplicate window schema', () => {
    expect(LibrarySettingsSchema.shape.duplicateWindowEntryOnlySeconds).toBe(
      DuplicateWindowSecondsSchema,
    );
  });

  it('reuses the entry-exit duplicate window schema', () => {
    expect(LibrarySettingsSchema.shape.duplicateWindowEntryExitSeconds).toBe(
      DuplicateWindowSecondsSchema,
    );
  });

  it('reuses the clock time schema', () => {
    expect(LibrarySettingsSchema.shape.closeTime).toBe(ClockTimeSchema);
  });

  it('supports all public inferred settings types', () => {
    const kiosk: KioskSettings = settings;
    const read: SettingsResponse = kiosk;
    const request: UpdateSettingsRequest = read;
    const response: UpdateSettingsResponse = request;

    const exchange: UpdateSettingsExchange = { request, response };

    expect(UpdateSettingsExchangeSchema.parse(exchange)).toEqual(exchange);
  });
});

describe('UpdateSettingsExchangeSchema', () => {
  const alternative: LibrarySettings = {
    scanMode: 'entry_exit',
    duplicateWindowEntryOnlySeconds: 300,
    duplicateWindowEntryExitSeconds: 120,
    closeTime: '18:00',
  };

  it('accepts matching request and response settings', () => {
    const input = {
      request: settings,
      response: { ...settings },
    };

    expect(UpdateSettingsExchangeSchema.parse(input)).toEqual(input);
  });

  it('accepts matching non-default settings', () => {
    const input = {
      request: alternative,
      response: { ...alternative },
    };

    expect(UpdateSettingsExchangeSchema.parse(input)).toEqual(input);
  });

  it.each(fields)('rejects a mismatch in %s', (field) => {
    const result = UpdateSettingsExchangeSchema.safeParse({
      request: settings,
      response: {
        ...settings,
        [field]: alternative[field],
      },
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({
          code: 'custom',
          path: ['response', field],
          message: `Updated settings do not match the requested ${field}`,
        }),
      ]);
    }
  });

  it('reports all four mismatches', () => {
    const result = UpdateSettingsExchangeSchema.safeParse({
      request: settings,
      response: alternative,
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toHaveLength(4);

      for (const field of fields) {
        expect(result.error.issues).toContainEqual(
          expect.objectContaining({
            code: 'custom',
            path: ['response', field],
          }),
        );
      }
    }
  });

  it('reports mismatches in the reverse direction', () => {
    const result = UpdateSettingsExchangeSchema.safeParse({
      request: alternative,
      response: settings,
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toHaveLength(4);
    }
  });

  const malformed = [
    { name: 'undefined', value: undefined },
    { name: 'null', value: null },
    { name: 'empty object', value: {} },
    { name: 'empty array', value: [] },
    { name: 'nonempty array', value: [settings] },
    { name: 'string', value: 'invalid' },
    { name: 'number', value: 0 },
    { name: 'boolean', value: false },
    { name: 'partial settings', value: { scanMode: 'entry_only' } },
    { name: 'invalid mode', value: { ...settings, scanMode: 'INVALID' } },
    { name: 'invalid window', value: { ...settings, duplicateWindowEntryOnlySeconds: NaN } },
    { name: 'invalid time', value: { ...settings, closeTime: '24:00' } },
    { name: 'unknown property', value: { ...settings, role: 'admin' } },
  ];

  it.each(malformed)('safely rejects malformed $name', ({ value }) => {
    const inputs = [
      { request: value, response: settings },
      { request: settings, response: value },
      { request: value, response: value },
    ];

    for (const input of inputs) {
      const result = UpdateSettingsExchangeSchema.safeParse(input);

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.issues.length).toBeGreaterThan(0);
      }
    }
  });

  it('rejects a missing request', () => {
    expect(
      UpdateSettingsExchangeSchema.safeParse({
        response: settings,
      }).success,
    ).toBe(false);
  });

  it('rejects a missing response', () => {
    expect(
      UpdateSettingsExchangeSchema.safeParse({
        request: settings,
      }).success,
    ).toBe(false);
  });

  it('rejects unknown envelope properties', () => {
    expect(
      UpdateSettingsExchangeSchema.safeParse({
        request: settings,
        response: settings,
        role: 'admin',
      }).success,
    ).toBe(false);
  });

  it('does not mutate request or response', () => {
    const input = {
      request: Object.freeze({ ...settings }),
      response: Object.freeze({ ...alternative }),
    };

    const original = structuredClone(input);

    expect(UpdateSettingsExchangeSchema.safeParse(input).success).toBe(false);
    expect(input).toEqual(original);
  });

  it('remains usable after malformed input', () => {
    expect(
      UpdateSettingsExchangeSchema.safeParse({
        request: [],
        response: null,
      }).success,
    ).toBe(false);

    expect(
      UpdateSettingsExchangeSchema.safeParse({
        request: settings,
        response: settings,
      }).success,
    ).toBe(true);
  });
});
