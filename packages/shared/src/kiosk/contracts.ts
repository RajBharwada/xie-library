import { z } from 'zod';

import { UtcTimestampSchema } from '../common/dates.js';
import { DepartmentSchema } from '../common/domain.js';
import { PersonIdentifierSchema, RequestIdSchema } from '../common/identifiers.js';
import { compareUtcTimestamps } from '../common/timestamp-comparison.js';

/**
 * Compatibility representation used by the existing kiosk contract.
 *
 * Operational settings and attendance records use AttendanceModeSchema.
 */
export const KioskModeSchema = z.enum(['ENTRY_ONLY', 'ENTRY_EXIT']);

export type KioskMode = z.infer<typeof KioskModeSchema>;

/**
 * Business outcomes returned after a kiosk scan is processed.
 */
export const KioskScanOutcomeSchema = z.enum([
  'WELCOME',
  'GOODBYE',
  'INVALID_ID',
  'INACTIVE_ID',
  'ALREADY_LOGGED',
]);

export type KioskScanOutcome = z.infer<typeof KioskScanOutcomeSchema>;

/**
 * Attendance-changing actions.
 */
export const KioskAttendanceActionSchema = z.enum(['ENTRY', 'EXIT']);

export type KioskAttendanceAction = z.infer<typeof KioskAttendanceActionSchema>;

/**
 * The original scan identity and payload.
 *
 * Device identity must come from authenticated server context,
 * never from this request.
 */
export const KioskScanRequestSchema = z.strictObject({
  scanId: RequestIdSchema,
  barcode: PersonIdentifierSchema,
  scannedAt: UtcTimestampSchema,
});

export type KioskScanRequest = z.infer<typeof KioskScanRequestSchema>;

/**
 * Minimal person information permitted on the kiosk display.
 */
export const KioskDisplayPersonSchema = z.strictObject({
  firstName: z.string().trim().min(1).max(250),
  department: DepartmentSchema,
});

export type KioskDisplayPerson = z.infer<typeof KioskDisplayPersonSchema>;

const KioskWelcomeResponseSchema = z.strictObject({
  outcome: z.literal('WELCOME'),
  attendanceAction: z.literal('ENTRY'),
  person: KioskDisplayPersonSchema,
  scannedAt: UtcTimestampSchema,
});

const KioskGoodbyeResponseSchema = z.strictObject({
  outcome: z.literal('GOODBYE'),
  attendanceAction: z.literal('EXIT'),
  person: KioskDisplayPersonSchema,
  scannedAt: UtcTimestampSchema,
});

const KioskInvalidIdResponseSchema = z.strictObject({
  outcome: z.literal('INVALID_ID'),
  scannedAt: UtcTimestampSchema,
});

const KioskInactiveIdResponseSchema = z.strictObject({
  outcome: z.literal('INACTIVE_ID'),
  scannedAt: UtcTimestampSchema,
});

const KioskAlreadyLoggedResponseSchema = z.strictObject({
  outcome: z.literal('ALREADY_LOGGED'),
  person: KioskDisplayPersonSchema,
  scannedAt: UtcTimestampSchema,
});

/**
 * Strict outcome-specific response contract.
 *
 * Invalid and inactive identifiers must not disclose person details.
 * Only successful attendance-changing outcomes contain an action.
 */
export const KioskScanResponseSchema = z.discriminatedUnion('outcome', [
  KioskWelcomeResponseSchema,
  KioskGoodbyeResponseSchema,
  KioskInvalidIdResponseSchema,
  KioskInactiveIdResponseSchema,
  KioskAlreadyLoggedResponseSchema,
]);

export type KioskScanResponse = z.infer<typeof KioskScanResponseSchema>;

/**
 * Validates contextual consistency between a scan and its response.
 *
 * The response timestamp represents the original scan instant,
 * including during offline synchronization and idempotent replay.
 */
export const KioskScanExchangeSchema = z
  .strictObject({
    request: KioskScanRequestSchema,
    response: KioskScanResponseSchema,
  })
  .superRefine(({ request, response }, ctx) => {
    const comparison = compareUtcTimestamps(request.scannedAt, response.scannedAt);

    if (comparison !== null && comparison !== 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['response', 'scannedAt'],
        message: 'Response scan timestamp must match the original scan instant',
      });
    }
  });

export type KioskScanExchange = z.infer<typeof KioskScanExchangeSchema>;
