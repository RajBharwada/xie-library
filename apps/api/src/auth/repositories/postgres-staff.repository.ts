import type { QueryResultRow } from 'pg';

import { EmailSchema, StaffProfileSchema } from '@xie-library/shared';

import type { DatabaseQueryable } from '../../lib/database/query.js';

import type { StaffRecord, StaffRepository } from './staff.repository.js';

interface StaffRow extends QueryResultRow {
  id: string;
  xie_id: string;
  full_name: string;
  email: string;
  role: string;
  is_active: boolean;
  person_is_active: boolean;
  totp_secret_encrypted: string | null;
  created_at: Date;
}

const STAFF_PROJECTION = `
  SELECT
    s.id,
    s.xie_id,
    p.full_name,
    s.email,
    s.role,
    s.is_active,
    p.is_active AS person_is_active,
    convert_from(
      s.totp_secret_encrypted,
      'UTF8'
    ) AS totp_secret_encrypted,
    s.created_at
  FROM public.staff AS s
  INNER JOIN public.people AS p
    ON p.xie_id = s.xie_id
`;

function mapStaff(row: StaffRow): StaffRecord {
  const profile = StaffProfileSchema.safeParse({
    id: row.id,
    xieId: row.xie_id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
  });

  if (
    !profile.success ||
    typeof row.is_active !== 'boolean' ||
    typeof row.person_is_active !== 'boolean' ||
    !(row.created_at instanceof Date) ||
    !Number.isFinite(row.created_at.getTime()) ||
    (row.totp_secret_encrypted !== null &&
      (typeof row.totp_secret_encrypted !== 'string' || row.totp_secret_encrypted.length === 0))
  ) {
    throw new Error('Invalid persisted staff record');
  }

  return {
    ...profile.data,
    isActive: row.is_active,
    personIsActive: row.person_is_active,
    totpSecretEncrypted: row.totp_secret_encrypted,
    createdAt: new Date(row.created_at.getTime()),
  };
}

export class PostgresStaffRepository implements StaffRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  async findById(id: string): Promise<StaffRecord | null> {
    if (!/^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/.test(id)) {
      return null;
    }

    const result = await this.database.query<StaffRow>(
      `${STAFF_PROJECTION} WHERE s.id = $1::uuid`,
      [id],
    );

    const staff = this.readResult(result.rows);

    if (staff !== null && staff.id.toLowerCase() !== id.toLowerCase()) {
      throw new Error('Persisted staff identity mismatch');
    }

    return staff;
  }

  async findByEmail(email: string): Promise<StaffRecord | null> {
    const parsed = EmailSchema.safeParse(email);

    if (!parsed.success) {
      return null;
    }

    const result = await this.database.query<StaffRow>(`${STAFF_PROJECTION} WHERE s.email = $1`, [
      parsed.data,
    ]);

    const staff = this.readResult(result.rows);

    if (staff !== null && staff.email !== parsed.data) {
      throw new Error('Persisted staff identity mismatch');
    }

    return staff;
  }

  /**
   * The supplied queryable must belong to an active transaction.
   * Locks remain held until the transaction owner commits or rolls back.
   */
  async findByIdForUpdate(id: string): Promise<StaffRecord | null> {
    if (!/^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$/.test(id)) {
      return null;
    }

    const result = await this.database.query<StaffRow>(
      `${STAFF_PROJECTION} WHERE s.id = $1::uuid FOR UPDATE OF s, p`,
      [id],
    );

    const staff = this.readResult(result.rows);

    if (staff !== null && staff.id.toLowerCase() !== id.toLowerCase()) {
      throw new Error('Persisted staff identity mismatch');
    }

    return staff;
  }

  private readResult(rows: StaffRow[]): StaffRecord | null {
    if (rows.length === 0) {
      return null;
    }

    const row = rows[0];

    if (rows.length !== 1 || row === undefined) {
      throw new Error('Unexpected staff lookup result');
    }

    return mapStaff(row);
  }
}
