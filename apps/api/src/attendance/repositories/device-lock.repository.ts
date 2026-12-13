import { KioskDeviceIdSchema } from '@xie-library/shared';

import type { DatabaseQueryable } from '../../lib/database/query.js';

interface DeviceLockRow {
  id: string;
  is_active: boolean;
}

export class PostgresAttendanceDeviceLockRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  /**
   * Requires an authenticated device identity and
   * a transaction-bound database interface.
   *
   * This is not a replacement for authentication.
   */

  /**
   * Revalidates the authenticated credential under the device row lock.
   * The credential hash must originate from server-side authentication.
   */
  async lockAuthenticatedDevice(deviceIdInput: string, credentialHash: string): Promise<boolean> {
    const deviceId = KioskDeviceIdSchema.parse(deviceIdInput);

    if (!/^[0-9a-f]{64}$/.test(credentialHash)) {
      throw new Error('ATTENDANCE_INVALID_CREDENTIAL_HASH');
    }

    const result = await this.database.query<DeviceLockRow>(
      `
        SELECT id, is_active
        FROM public.kiosk_devices
        WHERE id = $1::uuid
          AND token_hash = $2
          AND is_active = TRUE
        FOR UPDATE
      `,
      [deviceId, credentialHash],
    );

    if (result.rows.length === 0) {
      return false;
    }

    const row = result.rows[0];

    if (
      result.rows.length !== 1 ||
      row === undefined ||
      KioskDeviceIdSchema.parse(row.id) !== deviceId ||
      row.is_active !== true
    ) {
      throw new Error('ATTENDANCE_DEVICE_INVALID_RECORD');
    }

    return true;
  }

  async lockActiveDevice(deviceIdInput: string): Promise<boolean> {
    const deviceId = KioskDeviceIdSchema.parse(deviceIdInput);

    const result = await this.database.query<DeviceLockRow>(
      `
        SELECT id, is_active
        FROM public.kiosk_devices
        WHERE id = $1::uuid
        FOR UPDATE
      `,
      [deviceId],
    );

    if (result.rows.length === 0) {
      return false;
    }

    const row = result.rows[0];

    if (
      result.rows.length !== 1 ||
      row === undefined ||
      KioskDeviceIdSchema.parse(row.id) !== deviceId ||
      typeof row.is_active !== 'boolean'
    ) {
      throw new Error('ATTENDANCE_DEVICE_INVALID_RECORD');
    }

    return row.is_active;
  }
}
