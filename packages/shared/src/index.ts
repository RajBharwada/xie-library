import { z } from 'zod';

export const APP_NAME = 'XIE Library Attendance System';

export const APP_VERSION = '0.1.0';

// Health API
export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string().min(1),
  timestamp: z.iso.datetime(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

// Kiosk configuration
export const KioskModeSchema = z.enum(['ENTRY_ONLY', 'ENTRY_EXIT']);

export type KioskMode = z.infer<typeof KioskModeSchema>;

// Kiosk scan request
// Device identity comes from authenticated kiosk context, never the request body.
// Both online and offline scans use the same contract.
export const KioskScanRequestSchema = z
  .object({
    scanId: z.uuid({ version: 'v4' }),
    barcode: z.string().trim().min(1).max(128),
    scannedAt: z.iso.datetime(),
  })
  .strict();

export type KioskScanRequest = z.infer<typeof KioskScanRequestSchema>;

// Kiosk scan outcomes
export const KioskScanOutcomeSchema = z.enum([
  'WELCOME',
  'GOODBYE',
  'INVALID_ID',
  'INACTIVE_ID',
  'ALREADY_LOGGED',
]);

export type KioskScanOutcome = z.infer<typeof KioskScanOutcomeSchema>;

export const KioskAttendanceActionSchema = z.enum(['ENTRY', 'EXIT']);

export type KioskAttendanceAction = z.infer<typeof KioskAttendanceActionSchema>;

// Only the information needed by the kiosk screen is returned.
export const KioskDisplayPersonSchema = z.object({
  firstName: z.string().min(1),
  department: z.string().min(1),
});

export type KioskDisplayPerson = z.infer<typeof KioskDisplayPersonSchema>;

// Kiosk scan response
export const KioskScanResponseSchema = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('WELCOME'),
    attendanceAction: z.literal('ENTRY'),
    person: KioskDisplayPersonSchema,
    scannedAt: z.iso.datetime(),
  }),

  z.object({
    outcome: z.literal('GOODBYE'),
    attendanceAction: z.literal('EXIT'),
    person: KioskDisplayPersonSchema,
    scannedAt: z.iso.datetime(),
  }),

  z.object({
    outcome: z.literal('INVALID_ID'),
    scannedAt: z.iso.datetime(),
  }),

  z.object({
    outcome: z.literal('INACTIVE_ID'),
    person: KioskDisplayPersonSchema,
    scannedAt: z.iso.datetime(),
  }),

  z.object({
    outcome: z.literal('ALREADY_LOGGED'),
    person: KioskDisplayPersonSchema,
    scannedAt: z.iso.datetime(),
  }),
]);

export type KioskScanResponse = z.infer<typeof KioskScanResponseSchema>;

export { STAFF_ROLES, StaffRoleSchema, TOTP_REQUIRED_ROLES, requiresTotp } from './auth/roles.js';

export type { StaffRole } from './auth/roles.js';

export * from './auth/contracts.js';

export * from './common/identifiers.js';
export * from './common/dates.js';
export * from './common/domain.js';

export * from './common/errors.js';
export * from './common/pagination.js';
export * from './common/filters.js';

export * from './people/contracts.js';
export * from './attendance/contracts.js';

export * from './analytics/common.js';
export * from './analytics/contracts.js';

export * from './settings/contracts.js';

export * from './kiosk/contracts.js';

export * from './kiosk/device-contracts.js';

export { compareUtcTimestamps } from './common/timestamp-comparison.js';
