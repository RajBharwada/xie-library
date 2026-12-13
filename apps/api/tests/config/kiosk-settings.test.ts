import { describe, expect, it } from 'vitest';

import { parseKioskSettings } from '../../src/config/kiosk-settings.js';

const validSettings = {
  scanMode: 'entry_only',
  duplicateWindowEntryOnlySeconds: 600,
  duplicateWindowEntryExitSeconds: 60,
  closeTime: '16:30',
};

describe('parseKioskSettings', () => {
  it('accepts valid kiosk settings', () => {
    expect(parseKioskSettings(validSettings)).toEqual(validSettings);
  });

  it('accepts entry_exit mode', () => {
    expect(
      parseKioskSettings({
        ...validSettings,
        scanMode: 'entry_exit',
      }).scanMode,
    ).toBe('entry_exit');
  });

  it('rejects an unsupported scan mode', () => {
    expect(() =>
      parseKioskSettings({
        ...validSettings,
        scanMode: 'ENTRY_ONLY',
      }),
    ).toThrow('Invalid kiosk settings configuration');
  });

  it('rejects non-positive duplicate windows', () => {
    expect(() =>
      parseKioskSettings({
        ...validSettings,
        duplicateWindowEntryOnlySeconds: 0,
      }),
    ).toThrow('Invalid kiosk settings configuration');
  });

  it('rejects fractional duplicate windows', () => {
    expect(() =>
      parseKioskSettings({
        ...validSettings,
        duplicateWindowEntryExitSeconds: 60.5,
      }),
    ).toThrow('Invalid kiosk settings configuration');
  });

  it('rejects invalid closing times', () => {
    for (const closeTime of ['25:00', '16:75', '4:30', 'invalid']) {
      expect(() =>
        parseKioskSettings({
          ...validSettings,
          closeTime,
        }),
      ).toThrow('Invalid kiosk settings configuration');
    }
  });

  it('rejects unexpected settings fields', () => {
    expect(() =>
      parseKioskSettings({
        ...validSettings,
        deviceId: 'unexpected',
      }),
    ).toThrow('Invalid kiosk settings configuration');
  });

  it.each(['duplicateWindowEntryOnlySeconds', 'duplicateWindowEntryExitSeconds'] as const)(
    'accepts the minimum and maximum values for %s',
    (setting) => {
      expect(
        parseKioskSettings({
          ...validSettings,
          [setting]: 1,
        })[setting],
      ).toBe(1);

      expect(
        parseKioskSettings({
          ...validSettings,
          [setting]: 86400,
        })[setting],
      ).toBe(86400);
    },
  );

  it.each(['duplicateWindowEntryOnlySeconds', 'duplicateWindowEntryExitSeconds'] as const)(
    'rejects values above 86400 for %s',
    (setting) => {
      expect(() =>
        parseKioskSettings({
          ...validSettings,
          [setting]: 86401,
        }),
      ).toThrow('Invalid kiosk settings configuration');
    },
  );
});
