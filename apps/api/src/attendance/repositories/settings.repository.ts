import { LibrarySettingsSchema, type LibrarySettings } from '@xie-library/shared';

import type { DatabaseQueryable } from '../../lib/database/query.js';

interface SettingsRow {
  key: string;
  value: unknown;
}

const SETTINGS_KEYS = [
  'scan_mode',
  'duplicate_window_entry_only',
  'duplicate_window_entry_exit',
  'close_time',
] as const;

export class PostgresAttendanceSettingsRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  async read(): Promise<LibrarySettings> {
    const result = await this.database.query<SettingsRow>(
      `
        SELECT key, value
        FROM public.settings
        WHERE key = ANY($1::text[])
      `,
      [SETTINGS_KEYS],
    );

    const values = new Map<string, unknown>();

    for (const row of result.rows) {
      if (values.has(row.key)) {
        throw new Error('ATTENDANCE_SETTINGS_DUPLICATE_KEY');
      }

      values.set(row.key, row.value);
    }

    if (values.size !== SETTINGS_KEYS.length || SETTINGS_KEYS.some((key) => !values.has(key))) {
      throw new Error('ATTENDANCE_SETTINGS_INCOMPLETE');
    }

    const parsed = LibrarySettingsSchema.safeParse({
      scanMode: values.get('scan_mode'),

      duplicateWindowEntryOnlySeconds: values.get('duplicate_window_entry_only'),

      duplicateWindowEntryExitSeconds: values.get('duplicate_window_entry_exit'),

      closeTime: values.get('close_time'),
    });

    if (!parsed.success) {
      throw new Error('ATTENDANCE_SETTINGS_INVALID');
    }

    return parsed.data;
  }
}
