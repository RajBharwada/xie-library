import type { QueryResultRow } from 'pg';

import type { DatabaseQueryable } from '../../lib/database/query.js';

import { AUTH_CONFIG } from '../constants.js';

const HASH = /^[0-9a-f]{64}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_ATTEMPTS = AUTH_CONFIG.TOTP.MAX_ATTEMPTS;

const TTL_MS = AUTH_CONFIG.TOTP.CHALLENGE_TTL_MS;

const MAX_STEP = (1n << 63n) - 1n;

export interface TotpChallengeRecord {
  idHash: string;
  staffId: string;
  createdAt: Date;
  expiresAt: Date;
  attempts: number;
  consumedAt: Date | null;
}

interface ChallengeRow extends QueryResultRow {
  id_hash: string;
  staff_id: string;
  created_at: Date;
  expires_at: Date;
  attempts: number;
  consumed_at: Date | null;
}

function assertHash(value: string): void {
  if (typeof value !== 'string' || !HASH.test(value)) {
    throw new Error('Invalid TOTP challenge hash');
  }
}

function assertStaffId(value: string): void {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new Error('Invalid TOTP staff identity');
  }
}

function assertDate(value: Date): void {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('Invalid TOTP challenge timestamp');
  }
}

function assertStep(value: bigint): void {
  if (typeof value !== 'bigint' || value < 0n || value > MAX_STEP) {
    throw new Error('Invalid persisted TOTP step');
  }
}

function mapChallenge(row: ChallengeRow): TotpChallengeRecord {
  assertHash(row.id_hash);
  assertStaffId(row.staff_id);
  assertDate(row.created_at);
  assertDate(row.expires_at);

  if (row.consumed_at !== null) {
    assertDate(row.consumed_at);
  }

  const lifetime = row.expires_at.getTime() - row.created_at.getTime();

  if (
    lifetime <= 0 ||
    lifetime > TTL_MS ||
    !Number.isInteger(row.attempts) ||
    row.attempts < 0 ||
    row.attempts > MAX_ATTEMPTS ||
    (row.consumed_at !== null && row.consumed_at.getTime() < row.created_at.getTime())
  ) {
    throw new Error('Invalid persisted TOTP challenge');
  }

  return {
    idHash: row.id_hash,
    staffId: row.staff_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    attempts: row.attempts,
    consumedAt: row.consumed_at,
  };
}

/**
 * Mutating operations must use the same database
 * transaction as the authentication completion service.
 *
 * Lock order:
 * staff/person -> challenge -> session.
 */
export class PostgresTotpRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  async lockEligibleStaff(staffId: string): Promise<boolean> {
    assertStaffId(staffId);

    const result = await this.database.query(
      `
        SELECT s.id
        FROM public.staff AS s
        JOIN public.people AS p
          ON p.xie_id = s.xie_id
        WHERE s.id = $1::uuid
          AND s.is_active = TRUE
          AND p.is_active = TRUE
          AND s.role IN ('librarian', 'admin')
          AND s.totp_secret_encrypted IS NOT NULL
        FOR UPDATE OF s, p
      `,
      [staffId],
    );

    if (result.rows.length > 1) {
      throw new Error('Unexpected TOTP staff lookup result');
    }

    return result.rows.length === 1;
  }

  async find(idHash: string): Promise<TotpChallengeRecord | null> {
    return this.read(idHash, false);
  }

  async findAndLock(idHash: string): Promise<TotpChallengeRecord | null> {
    return this.read(idHash, true);
  }

  private async read(idHash: string, lock: boolean): Promise<TotpChallengeRecord | null> {
    assertHash(idHash);

    const result = await this.database.query<ChallengeRow>(
      `
        SELECT
          id_hash,
          staff_id,
          created_at,
          expires_at,
          attempts,
          consumed_at
        FROM public.totp_challenges
        WHERE id_hash = $1
        ${lock ? 'FOR UPDATE' : ''}
      `,
      [idHash],
    );

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];

    if (result.rows.length !== 1 || row === undefined || row.id_hash !== idHash) {
      throw new Error('Unexpected TOTP challenge lookup result');
    }

    return mapChallenge(row);
  }

  async replacePending(staffId: string, idHash: string, now: Date): Promise<void> {
    assertStaffId(staffId);
    assertHash(idHash);
    assertDate(now);

    if (!(await this.lockEligibleStaff(staffId))) {
      throw new Error('TOTP challenge creation rejected');
    }

    const expiresAt = new Date(now.getTime() + TTL_MS);

    assertDate(expiresAt);

    await this.database.query(
      `
        UPDATE public.totp_challenges
        SET consumed_at = GREATEST(
          created_at,
          $2::timestamptz
        )
        WHERE staff_id = $1::uuid
          AND consumed_at IS NULL
      `,
      [staffId, now],
    );

    const result = await this.database.query(
      `
        INSERT INTO public.totp_challenges (
          id_hash,
          staff_id,
          created_at,
          expires_at,
          attempts,
          consumed_at
        )
        VALUES (
          $1,
          $2::uuid,
          $3::timestamptz,
          $4::timestamptz,
          0,
          NULL
        )
      `,
      [idHash, staffId, now, expiresAt],
    );

    if (result.rowCount !== 1) {
      throw new Error('TOTP challenge creation failed');
    }
  }

  async recordFailure(idHash: string, staffId: string, now: Date): Promise<boolean> {
    assertHash(idHash);
    assertStaffId(staffId);
    assertDate(now);

    const result = await this.database.query(
      `
        UPDATE public.totp_challenges
        SET
          attempts = attempts + 1,
          consumed_at = CASE
            WHEN attempts + 1 >= ${MAX_ATTEMPTS}
              THEN $3::timestamptz
            ELSE NULL
          END
        WHERE id_hash = $1
          AND staff_id = $2::uuid
          AND consumed_at IS NULL
          AND attempts < ${MAX_ATTEMPTS}
          AND created_at <= $3::timestamptz
          AND expires_at > $3::timestamptz
      `,
      [idHash, staffId, now],
    );

    return this.updated(result.rowCount);
  }

  async consume(idHash: string, staffId: string, now: Date): Promise<boolean> {
    assertHash(idHash);
    assertStaffId(staffId);
    assertDate(now);

    const result = await this.database.query(
      `
        UPDATE public.totp_challenges
        SET consumed_at = $3::timestamptz
        WHERE id_hash = $1
          AND staff_id = $2::uuid
          AND consumed_at IS NULL
          AND attempts < ${MAX_ATTEMPTS}
          AND created_at <= $3::timestamptz
          AND expires_at > $3::timestamptz
      `,
      [idHash, staffId, now],
    );

    return this.updated(result.rowCount);
  }

  async readLastUsedStep(staffId: string): Promise<bigint | null> {
    assertStaffId(staffId);

    const result = await this.database.query<
      QueryResultRow & {
        last_used_step: string | null;
      }
    >(
      `
        SELECT
          totp_last_used_step::text AS last_used_step
        FROM public.staff
        WHERE id = $1::uuid
        FOR UPDATE
      `,
      [staffId],
    );

    const row = result.rows[0];

    if (result.rows.length !== 1 || row === undefined) {
      throw new Error('TOTP replay state unavailable');
    }

    if (row.last_used_step === null) {
      return null;
    }

    if (!/^(0|[1-9][0-9]*)$/.test(row.last_used_step)) {
      throw new Error('Invalid persisted TOTP step');
    }

    const step = BigInt(row.last_used_step);

    assertStep(step);

    return step;
  }

  async advanceLastUsedStep(staffId: string, step: bigint): Promise<boolean> {
    assertStaffId(staffId);
    assertStep(step);

    const result = await this.database.query(
      `
        UPDATE public.staff
        SET totp_last_used_step = $2::bigint
        WHERE id = $1::uuid
          AND is_active = TRUE
          AND role IN ('librarian', 'admin')
          AND totp_secret_encrypted IS NOT NULL
          AND (
            totp_last_used_step IS NULL
            OR totp_last_used_step < $2::bigint
          )
      `,
      [staffId, step.toString()],
    );

    return this.updated(result.rowCount);
  }

  async deleteExpired(now: Date): Promise<number> {
    assertDate(now);

    const result = await this.database.query(
      `
        DELETE FROM public.totp_challenges
        WHERE expires_at <= $1::timestamptz
      `,
      [now],
    );

    return result.rowCount ?? 0;
  }

  private updated(count: number | null): boolean {
    if (count === 0) {
      return false;
    }

    if (count !== 1) {
      throw new Error('Unexpected TOTP mutation result');
    }

    return true;
  }
}
