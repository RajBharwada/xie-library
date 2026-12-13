import { timingSafeEqual } from 'node:crypto';

import { EmailSchema } from '@xie-library/shared';

import type { QueryResultRow } from 'pg';

import type { DatabaseQueryable } from '../../lib/database/query.js';

import type {
  OtpRepository,
  OtpIssueInput,
  OtpIssueResult,
  OtpConsumeInput,
  OtpConsumeResult,
} from './otp.repository.js';

export interface AuthTransactionDatabase extends DatabaseQueryable {
  transaction<T>(operation: (transaction: DatabaseQueryable) => Promise<T>): Promise<T>;
}

interface OtpRow extends QueryResultRow {
  issuance_id: string;
  staff_id: string;
  code_hash: string;
  issued_at: Date;
  expires_at: Date;
  attempts: number;
  used: boolean;
  invalidated_at: Date | null;
}

function assertHash(hash: string): void {
  if (!/^[a-f0-9]{64}$/.test(hash)) {
    throw new Error('Invalid OTP hash');
  }
}

function assertDate(value: Date): void {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('Invalid OTP timestamp');
  }
}

function assertUuid(value: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('Invalid OTP identity');
  }
}

async function lockEmail(transaction: DatabaseQueryable, email: string): Promise<void> {
  await transaction.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `xie:login-otp:${email}`,
  ]);
}

async function currentTime(transaction: DatabaseQueryable): Promise<Date> {
  const result = await transaction.query<{ now: Date }>('SELECT clock_timestamp() AS now');

  const now = result.rows[0]?.now;

  if (result.rows.length !== 1 || now === undefined) {
    throw new Error('Database clock unavailable');
  }

  assertDate(now);

  return now;
}

export class PostgresOtpRepository implements OtpRepository {
  constructor(private readonly database: AuthTransactionDatabase) {}

  async issue(input: OtpIssueInput): Promise<OtpIssueResult> {
    const email = EmailSchema.parse(input.email);

    assertUuid(input.issuanceId);
    assertUuid(input.staffId);
    assertHash(input.codeHash);
    assertDate(input.issuedAt);
    assertDate(input.expiresAt);

    const ttl = input.expiresAt.getTime() - input.issuedAt.getTime();

    if (
      ttl !== 600000 ||
      !Number.isSafeInteger(input.cooldownMs) ||
      input.cooldownMs <= 0 ||
      input.cooldownMs > ttl
    ) {
      throw new Error('Invalid OTP lifetime');
    }

    return this.database.transaction(async (transaction) => {
      await lockEmail(transaction, email);

      const account = await transaction.query(
        `
          SELECT s.id
          FROM public.staff AS s
          JOIN public.people AS p
            ON p.xie_id = s.xie_id
          WHERE s.id = $1::uuid
            AND s.email = $2
            AND s.is_active = TRUE
            AND p.is_active = TRUE
          FOR SHARE OF s, p
        `,
        [input.staffId, email],
      );

      if (account.rows.length !== 1) {
        throw new Error('OTP account unavailable');
      }

      const now = await currentTime(transaction);

      const expiresAt = new Date(now.getTime() + ttl);

      const cooldownUntil = new Date(now.getTime() + input.cooldownMs);

      const result = await transaction.query(
        `
          INSERT INTO public.login_otps (
            email,
            issuance_id,
            staff_id,
            code_hash,
            issued_at,
            expires_at,
            cooldown_until,
            attempts,
            used,
            invalidated_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, 0, FALSE, NULL)
          ON CONFLICT (email)
          DO UPDATE SET
            issuance_id = EXCLUDED.issuance_id,
            staff_id = EXCLUDED.staff_id,
            code_hash = EXCLUDED.code_hash,
            issued_at = EXCLUDED.issued_at,
            expires_at = EXCLUDED.expires_at,
            cooldown_until = EXCLUDED.cooldown_until,
            attempts = 0,
            used = FALSE,
            invalidated_at = NULL
          WHERE public.login_otps.cooldown_until
            <= EXCLUDED.issued_at
        `,
        [email, input.issuanceId, input.staffId, input.codeHash, now, expiresAt, cooldownUntil],
      );

      if (result.rowCount === 0) {
        return 'cooldown_active';
      }

      if (result.rowCount !== 1) {
        throw new Error('Unexpected OTP issuance result');
      }

      return 'issued';
    });
  }

  async consume(input: OtpConsumeInput): Promise<OtpConsumeResult> {
    return this.database.transaction((transaction) =>
      this.consumeInTransaction(transaction, input),
    );
  }

  async consumeInTransaction(
    transaction: DatabaseQueryable,
    input: OtpConsumeInput,
  ): Promise<OtpConsumeResult> {
    const email = EmailSchema.parse(input.email);

    assertUuid(input.staffId);
    assertHash(input.candidateHash);
    assertDate(input.now);

    if (input.maxAttempts !== 5) {
      throw new Error('Invalid OTP attempt limit');
    }

    await lockEmail(transaction, email);

    const account = await transaction.query(
      `
        SELECT s.id
        FROM public.staff AS s
        JOIN public.people AS p
          ON p.xie_id = s.xie_id
        WHERE s.id = $1::uuid
          AND s.email = $2
          AND s.is_active = TRUE
          AND p.is_active = TRUE
        FOR UPDATE OF s, p
      `,
      [input.staffId, email],
    );

    if (account.rows.length !== 1) {
      return 'invalid';
    }

    const result = await transaction.query<OtpRow>(
      `
        SELECT
          issuance_id,
          staff_id,
          code_hash,
          issued_at,
          expires_at,
          attempts,
          used,
          invalidated_at
        FROM public.login_otps
        WHERE email = $1
        FOR UPDATE
      `,
      [email],
    );

    const record = result.rows[0];

    if (record === undefined || record.staff_id !== input.staffId) {
      return 'invalid';
    }

    if (result.rows.length !== 1) {
      throw new Error('Unexpected OTP lookup result');
    }

    const now = await currentTime(transaction);

    assertHash(record.code_hash);
    assertDate(record.issued_at);
    assertDate(record.expires_at);

    if (
      !Number.isSafeInteger(record.attempts) ||
      record.attempts < 0 ||
      typeof record.used !== 'boolean'
    ) {
      throw new Error('Invalid persisted OTP state');
    }

    if (record.invalidated_at !== null) {
      return 'invalidated';
    }

    if (record.used) {
      return 'already_used';
    }

    if (record.expires_at <= now) {
      return 'expired';
    }

    if (record.issued_at > now) {
      return 'invalid';
    }

    if (record.attempts >= input.maxAttempts) {
      return 'attempts_exceeded';
    }

    const matches = timingSafeEqual(
      Buffer.from(record.code_hash, 'hex'),
      Buffer.from(input.candidateHash, 'hex'),
    );

    const mutation = matches ? 'SET used = TRUE' : 'SET attempts = attempts + 1';

    const updated = await transaction.query(
      `
        UPDATE public.login_otps
        ${mutation}
        WHERE email = $1
          AND issuance_id = $2::uuid
      `,
      [email, record.issuance_id],
    );

    if (updated.rowCount !== 1) {
      throw new Error('OTP mutation rejected');
    }

    return matches ? 'consumed' : 'invalid';
  }

  async invalidateIfCurrent(emailInput: string, issuanceId: string, now: Date): Promise<boolean> {
    const email = EmailSchema.parse(emailInput);

    assertUuid(issuanceId);
    assertDate(now);

    const result = await this.database.query(
      `
        UPDATE public.login_otps
        SET invalidated_at = GREATEST(
          issued_at,
          clock_timestamp()
        )
        WHERE email = $1
          AND issuance_id = $2::uuid
          AND used = FALSE
          AND invalidated_at IS NULL
      `,
      [email, issuanceId],
    );

    if (result.rowCount !== 0 && result.rowCount !== 1) {
      throw new Error('Unexpected OTP invalidation result');
    }

    return result.rowCount === 1;
  }

  async deleteExpired(now: Date): Promise<number> {
    assertDate(now);

    const result = await this.database.query(
      `
        DELETE FROM public.login_otps
        WHERE expires_at <= $1::timestamptz
          AND cooldown_until <= $1::timestamptz
          AND expires_at <= clock_timestamp()
          AND cooldown_until <= clock_timestamp()
      `,
      [now],
    );

    return result.rowCount ?? 0;
  }
}
