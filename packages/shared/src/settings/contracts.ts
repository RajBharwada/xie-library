import { z } from 'zod';

import { ClockTimeSchema } from '../common/dates.js';
import { AttendanceModeSchema, DuplicateWindowSecondsSchema } from '../common/domain.js';

export const LibrarySettingsSchema = z.strictObject({
  scanMode: AttendanceModeSchema,
  duplicateWindowEntryOnlySeconds: DuplicateWindowSecondsSchema,
  duplicateWindowEntryExitSeconds: DuplicateWindowSecondsSchema,
  closeTime: ClockTimeSchema,
});

export type LibrarySettings = z.infer<typeof LibrarySettingsSchema>;

export const KioskSettingsSchema = LibrarySettingsSchema;

export type KioskSettings = z.infer<typeof KioskSettingsSchema>;

export const SettingsResponseSchema = LibrarySettingsSchema;

export const UpdateSettingsRequestSchema = LibrarySettingsSchema;

export const UpdateSettingsResponseSchema = LibrarySettingsSchema;

export type SettingsResponse = z.infer<typeof SettingsResponseSchema>;

export type UpdateSettingsRequest = z.infer<typeof UpdateSettingsRequestSchema>;

export type UpdateSettingsResponse = z.infer<typeof UpdateSettingsResponseSchema>;

export const UpdateSettingsExchangeSchema = z
  .strictObject({
    request: UpdateSettingsRequestSchema,
    response: UpdateSettingsResponseSchema,
  })
  .superRefine(({ request, response }, ctx) => {
    const fields = [
      'scanMode',
      'duplicateWindowEntryOnlySeconds',
      'duplicateWindowEntryExitSeconds',
      'closeTime',
    ] as const;

    for (const field of fields) {
      if (request[field] !== response[field]) {
        ctx.addIssue({
          code: 'custom',
          path: ['response', field],
          message: `Updated settings do not match the requested ${field}`,
        });
      }
    }
  });

export type UpdateSettingsExchange = z.infer<typeof UpdateSettingsExchangeSchema>;
