import { describe, expect, it } from 'vitest';

import * as shared from '../../src/index.js';
import { compareUtcTimestamps } from '../../src/common/timestamp-comparison.js';

describe('Public shared package exports', () => {
  const contextualSchemas = [
    'PeopleSearchExchangeSchema',
    'PersonProfileExchangeSchema',
    'VisitsExchangeSchema',
    'PersonVisitsExchangeSchema',
    'AnalyticsSummaryExchangeSchema',
    'DailyAnalyticsExchangeSchema',
    'DepartmentAnalyticsExchangeSchema',
    'DivisionAnalyticsExchangeSchema',
    'HourlyAnalyticsExchangeSchema',
    'DurationAnalyticsExchangeSchema',
    'DurationDistributionExchangeSchema',
    'TopVisitorsExchangeSchema',
    'UpdateSettingsExchangeSchema',
    'KioskScanExchangeSchema',
  ] as const;

  it.each(contextualSchemas)('exports contextual schema %s', (name) => {
    expect(typeof shared[name].safeParse).toBe('function');
  });

  const utilities = [
    'inclusiveCalendarDays',
    'getReportingDate',
    'tryGetReportingDate',
    'getDurationBucket',
    'compareUtcTimestamps',
  ] as const;

  it.each(utilities)('exports public utility %s', (name) => {
    expect(typeof shared[name]).toBe('function');
  });

  it('exports the canonical timestamp comparator instance', () => {
    expect(shared.compareUtcTimestamps).toBe(compareUtcTimestamps);
  });

  const internalHelpers = [
    'validatePageLimit',
    'validatePersonTypeCounts',
    'validateReportingDate',
    'validateDepartmentFilter',
    'validateDivisionFilters',
    'validateDurationMode',
  ];

  it.each(internalHelpers)('does not expose internal helper %s', (name) => {
    expect(Object.hasOwn(shared, name)).toBe(false);
  });
});

describe('Public attendance contract compatibility', () => {
  it('preserves the person visits query alias', () => {
    expect(shared.PersonVisitsQuerySchema).toBe(shared.VisitsQuerySchema);
  });

  it('preserves the person visits response alias', () => {
    expect(shared.PersonVisitsResponseSchema).toBe(shared.VisitsResponseSchema);
  });

  it('keeps the person-specific exchange distinct', () => {
    expect(shared.PersonVisitsExchangeSchema).not.toBe(shared.VisitsExchangeSchema);
  });

  it('requires person parameters only for person-specific exchanges', () => {
    const input = {
      query: {
        from: '2026-12-01',
        to: '2026-12-12',
      },
      response: {
        visits: [],
        nextCursor: null,
      },
    };

    expect(shared.VisitsExchangeSchema.safeParse(input).success).toBe(true);

    expect(shared.PersonVisitsExchangeSchema.safeParse(input).success).toBe(false);

    expect(
      shared.PersonVisitsExchangeSchema.safeParse({
        ...input,
        params: { xieId: 'XIE0001' },
      }).success,
    ).toBe(true);
  });
});

describe('Legacy public package compatibility', () => {
  const schemas = [
    'HealthResponseSchema',
    'StaffRoleSchema',
    'StaffProfileSchema',
    'EmailSchema',
    'OtpCodeSchema',
    'TotpCodeSchema',
    'RequestCodeRequestSchema',
    'RequestCodeResponseSchema',
    'VerifyCodeRequestSchema',
    'VerifyCodeResponseSchema',
    'VerifyTotpRequestSchema',
    'VerifyTotpResponseSchema',
    'AuthMeResponseSchema',
    'LogoutResponseSchema',
  ] as const;

  it.each(schemas)('preserves public schema %s', (name) => {
    expect(typeof shared[name].safeParse).toBe('function');
  });

  it('preserves the application name', () => {
    expect(shared.APP_NAME).toBe('XIE Library Attendance System');
  });

  it('exports the application version', () => {
    expect(shared.APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('preserves the authentication role utility', () => {
    expect(typeof shared.requiresTotp).toBe('function');
  });

  it('preserves authentication role constants', () => {
    expect(Array.isArray(shared.STAFF_ROLES)).toBe(true);
    expect(Object.hasOwn(shared, 'TOTP_REQUIRED_ROLES')).toBe(true);
  });
});

describe('Public settings contract compatibility', () => {
  const schemas = [
    'LibrarySettingsSchema',
    'KioskSettingsSchema',
    'SettingsResponseSchema',
    'UpdateSettingsRequestSchema',
    'UpdateSettingsResponseSchema',
  ] as const;

  it.each(schemas)('exports settings schema %s', (name) => {
    expect(typeof shared[name].parse).toBe('function');
    expect(typeof shared[name].safeParse).toBe('function');
  });

  const aliases = [
    'KioskSettingsSchema',
    'SettingsResponseSchema',
    'UpdateSettingsRequestSchema',
    'UpdateSettingsResponseSchema',
  ] as const;

  it.each(aliases)('preserves settings alias %s', (name) => {
    expect(shared[name]).toBe(shared.LibrarySettingsSchema);
  });

  it('keeps the settings exchange independent', () => {
    expect(shared.UpdateSettingsExchangeSchema).not.toBe(shared.LibrarySettingsSchema);
  });
});

describe('Public kiosk contract compatibility', () => {
  const schemas = [
    'KioskModeSchema',
    'KioskScanOutcomeSchema',
    'KioskAttendanceActionSchema',
    'KioskDisplayPersonSchema',
    'KioskScanRequestSchema',
    'KioskScanResponseSchema',
  ] as const;

  it.each(schemas)('exports kiosk schema %s', (name) => {
    expect(typeof shared[name].parse).toBe('function');
    expect(typeof shared[name].safeParse).toBe('function');
  });

  it('preserves uppercase kiosk mode compatibility', () => {
    expect(shared.KioskModeSchema.parse('ENTRY_ONLY')).toBe('ENTRY_ONLY');

    expect(shared.KioskModeSchema.parse('ENTRY_EXIT')).toBe('ENTRY_EXIT');
  });

  it('keeps kiosk mode distinct from persisted attendance mode', () => {
    expect(shared.KioskModeSchema).not.toBe(shared.AttendanceModeSchema);

    expect(shared.AttendanceModeSchema.safeParse('ENTRY_ONLY').success).toBe(false);

    expect(shared.KioskModeSchema.safeParse('entry_only').success).toBe(false);
  });

  it('preserves canonical request and response schema identities', () => {
    expect(shared.KioskScanExchangeSchema.shape.request).toBe(shared.KioskScanRequestSchema);

    expect(shared.KioskScanExchangeSchema.shape.response).toBe(shared.KioskScanResponseSchema);
  });
});

describe('Public kiosk device contract compatibility', () => {
  const schemas = [
    'KioskDeviceIdSchema',
    'KioskDeviceNameSchema',
    'KioskDeviceTokenSchema',
    'KioskDeviceIdentitySchema',
    'KioskDeviceMeResponseSchema',
    'KioskDeviceProfileSchema',
  ] as const;

  it.each(schemas)('exports device schema %s', (name) => {
    expect(typeof shared[name].parse).toBe('function');
    expect(typeof shared[name].safeParse).toBe('function');
  });

  it('reuses the canonical UUID primitive', () => {
    expect(shared.KioskDeviceIdSchema).toBe(shared.UuidSchema);
  });

  it('reuses device primitives in the identity contract', () => {
    expect(shared.KioskDeviceIdentitySchema.shape.deviceId).toBe(shared.KioskDeviceIdSchema);

    expect(shared.KioskDeviceIdentitySchema.shape.deviceName).toBe(shared.KioskDeviceNameSchema);
  });

  it('reuses the identity schema in the authenticated response', () => {
    expect(shared.KioskDeviceMeResponseSchema.shape.device).toBe(shared.KioskDeviceIdentitySchema);
  });

  it('preserves canonical device fields in administrative profiles', () => {
    expect(shared.KioskDeviceProfileSchema.shape.deviceId).toBe(shared.KioskDeviceIdSchema);

    expect(shared.KioskDeviceProfileSchema.shape.deviceName).toBe(shared.KioskDeviceNameSchema);

    expect(shared.KioskDeviceProfileSchema.shape.createdAt).toBe(shared.UtcTimestampSchema);
  });

  it('keeps staff and device identity contracts distinct', () => {
    expect(shared.KioskDeviceIdentitySchema).not.toBe(shared.StaffProfileSchema);

    expect(shared.KioskDeviceMeResponseSchema).not.toBe(shared.AuthMeResponseSchema);
  });

  it('keeps device identifiers distinct from scan request identifiers', () => {
    expect(shared.KioskDeviceIdSchema).not.toBe(shared.RequestIdSchema);

    expect(shared.KioskScanRequestSchema.shape.scanId).toBe(shared.RequestIdSchema);
  });

  it('keeps credential validation independent of staff authentication', () => {
    expect(shared.KioskDeviceTokenSchema).not.toBe(shared.OtpCodeSchema);

    expect(shared.KioskDeviceTokenSchema).not.toBe(shared.TotpCodeSchema);
  });

  it('does not expose credential fields through device identity', () => {
    expect(Object.keys(shared.KioskDeviceIdentitySchema.shape).sort()).toEqual([
      'deviceId',
      'deviceName',
    ]);
  });

  it('does not expose credential fields through device profiles', () => {
    expect(Object.keys(shared.KioskDeviceProfileSchema.shape).sort()).toEqual([
      'createdAt',
      'deviceId',
      'deviceName',
      'isActive',
      'lastSeen',
    ]);
  });

  it('preserves the credential-free scan request shape', () => {
    expect(Object.keys(shared.KioskScanRequestSchema.shape).sort()).toEqual([
      'barcode',
      'scanId',
      'scannedAt',
    ]);
  });

  it('keeps backend credential utilities outside the public package', () => {
    for (const name of ['generateToken', 'isValidToken', 'hashToken', 'verifyToken']) {
      expect(Object.hasOwn(shared, name)).toBe(false);
    }
  });
});
