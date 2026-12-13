import type { QueryResultRow } from 'pg';

import type { DatabaseQueryable } from '../../lib/database/query.js';

import { KioskDeviceIdSchema, KioskDeviceNameSchema } from '@xie-library/shared';

import type { KioskDeviceRecord, KioskDeviceRepository } from './kiosk.repository.js';

interface KioskDeviceRow extends QueryResultRow {
  id: string;
  name: string;
  token_hash: string;
  is_active: boolean;
  last_seen: Date | null;
  created_at: Date;
}

const SELECT_COLUMNS = `
  id,
  name,
  token_hash,
  is_active,
  last_seen,
  created_at
`;

function assertTokenHash(value: string): void {
  if (typeof value !== 'string' || value.length !== 64 || !/^[a-f0-9]{64}$/.test(value)) {
    throw new TypeError('Invalid kiosk credential hash');
  }
}

function assertDate(value: Date): void {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new TypeError('Invalid kiosk timestamp');
  }
}

function mapRecord(row: KioskDeviceRow): KioskDeviceRecord {
  KioskDeviceIdSchema.parse(row.id);
  KioskDeviceNameSchema.parse(row.name);

  assertTokenHash(row.token_hash);
  assertDate(row.created_at);

  if (row.last_seen !== null) {
    assertDate(row.last_seen);
  }

  if (typeof row.is_active !== 'boolean') {
    throw new TypeError('Invalid kiosk activity state');
  }

  return {
    id: row.id,
    name: row.name,
    tokenHash: row.token_hash,
    isActive: row.is_active,
    lastSeen: row.last_seen,
    createdAt: row.created_at,
  };
}

export class PostgresKioskDeviceRepository implements KioskDeviceRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  async findById(id: string): Promise<KioskDeviceRecord | null> {
    KioskDeviceIdSchema.parse(id);

    const result = await this.database.query<KioskDeviceRow>(
      `
          SELECT ${SELECT_COLUMNS}
          FROM public.kiosk_devices
          WHERE id = $1
        `,
      [id],
    );

    if (result.rows.length > 1) {
      throw new Error('Unexpected kiosk lookup cardinality');
    }

    const row = result.rows[0];

    return row === undefined ? null : mapRecord(row);
  }

  async findByTokenHash(tokenHash: string): Promise<KioskDeviceRecord | null> {
    assertTokenHash(tokenHash);

    const result = await this.database.query<KioskDeviceRow>(
      `
          SELECT ${SELECT_COLUMNS}
          FROM public.kiosk_devices
          WHERE token_hash = $1
        `,
      [tokenHash],
    );

    if (result.rows.length > 1) {
      throw new Error('Unexpected kiosk lookup cardinality');
    }

    const row = result.rows[0];

    return row === undefined ? null : mapRecord(row);
  }

  async touchIfActive(id: string, tokenHash: string, lastSeen: Date): Promise<boolean> {
    KioskDeviceIdSchema.parse(id);
    assertTokenHash(tokenHash);
    assertDate(lastSeen);

    const result = await this.database.query(
      `
        UPDATE public.kiosk_devices
        SET last_seen = GREATEST(
          last_seen,
          created_at,
          $3::timestamptz
        )
        WHERE id = $1
          AND token_hash = $2
          AND is_active = TRUE
      `,
      [id, tokenHash, lastSeen],
    );

    if (result.rowCount === 1) {
      return true;
    }

    if (result.rowCount === 0) {
      return false;
    }

    throw new Error('Unexpected kiosk update cardinality');
  }
}
