import { z } from 'zod';

import type { KioskSettings } from '../lib/kiosk/decision.js';

export const KioskSettingsSchema = z
  .object({
    scanMode: z.enum(['entry_only', 'entry_exit']),
    duplicateWindowEntryOnlySeconds: z.number().int().positive(),
    duplicateWindowEntryExitSeconds: z.number().int().positive(),
    closeTime: z.string().regex(
      /^(?:[01]\d|2[0-3]):[0-5]\d$/,
      'Expected a valid 24-hour HH:mm time',
    ),
  })
  .strict();

export function parseKioskSettings(value: unknown): KioskSettings {
  const result = KioskSettingsSchema.safeParse(value);

  if (!result.success) {
    const invalidFields = result.error.issues
      .map((issue) =>
        issue.path.length > 0 ? issue.path.join('.') : 'kiosk settings',
      )
      .join(', ');

    throw new Error(`Invalid kiosk settings configuration: ${invalidFields}`);
  }

  return result.data;
}
