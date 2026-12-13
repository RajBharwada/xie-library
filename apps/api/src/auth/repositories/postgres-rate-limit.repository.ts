import type {
  AuthRateLimitRepository,
  RateLimitRule,
  RateLimitResult,
} from './rate-limit.repository.js';

import type { AuthTransactionDatabase } from './postgres-otp.repository.js';

const SCOPES = new Set([
  'otp_request_email',
  'otp_request_ip',
  'otp_verify_email',
  'otp_verify_ip',
]);

function assertDate(value: Date): void {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('Invalid rate-limit timestamp');
  }
}

function validateRule(rule: RateLimitRule): void {
  if (
    !SCOPES.has(rule.scope) ||
    !/^[0-9a-f]{64}$/.test(rule.key) ||
    !Number.isSafeInteger(rule.limit) ||
    rule.limit <= 0 ||
    rule.limit > 100000 ||
    !Number.isSafeInteger(rule.windowMs) ||
    rule.windowMs <= 0 ||
    rule.windowMs > 86400000
  ) {
    throw new Error('Invalid rate-limit rule');
  }
}

function lockKey(rule: RateLimitRule): string {
  return `xie:auth-rate-limit:${rule.scope}:${rule.key}`;
}

export class PostgresAuthRateLimitRepository implements AuthRateLimitRepository {
  constructor(private readonly database: AuthTransactionDatabase) {}

  async consume(rules: readonly RateLimitRule[], now: Date): Promise<RateLimitResult> {
    assertDate(now);

    if (rules.length === 0 || rules.length > 16) {
      throw new Error('Invalid rate-limit rule count');
    }

    const ordered = rules.map((rule) => ({ ...rule }));

    for (const rule of ordered) {
      validateRule(rule);
    }

    const keys = ordered.map(lockKey);

    if (new Set(keys).size !== keys.length) {
      throw new Error('Duplicate rate-limit rule');
    }

    ordered.sort((a, b) => {
      const left = lockKey(a);
      const right = lockKey(b);

      return left < right ? -1 : left > right ? 1 : 0;
    });

    return this.database.transaction(async (transaction) => {
      for (const rule of ordered) {
        await transaction.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          lockKey(rule),
        ]);
      }

      const timestamp = await transaction.query<{ now: Date }>('SELECT clock_timestamp() AS now');

      const databaseNow = timestamp.rows[0]?.now;

      if (timestamp.rows.length !== 1 || databaseNow === undefined) {
        throw new Error('Database clock unavailable');
      }

      assertDate(databaseNow);

      let retryAfterMs = 0;

      for (const rule of ordered) {
        const cutoff = new Date(databaseNow.getTime() - rule.windowMs);

        const result = await transaction.query<{
          count: number;
        }>(
          `
            SELECT COUNT(*)::integer AS count
            FROM public.auth_rate_limit_events
            WHERE scope = $1
              AND key_hash = $2
              AND occurred_at > $3::timestamptz
          `,
          [rule.scope, rule.key, cutoff],
        );

        const count = result.rows[0]?.count;

        if (
          result.rows.length !== 1 ||
          count === undefined ||
          !Number.isSafeInteger(count) ||
          count < 0
        ) {
          throw new Error('Invalid rate-limit event count');
        }

        if (count >= rule.limit) {
          const boundary = await transaction.query<{
            retry_after_ms: string;
          }>(
            `
              SELECT GREATEST(
                1,
                CEIL(
                  EXTRACT(EPOCH FROM (
                    occurred_at - $4::timestamptz
                  )) * 1000
                )
              )::bigint::text AS retry_after_ms
              FROM public.auth_rate_limit_events
              WHERE scope = $1
                AND key_hash = $2
                AND occurred_at > $3::timestamptz
              ORDER BY occurred_at ASC
              OFFSET $5
              LIMIT 1
            `,
            [rule.scope, rule.key, cutoff, cutoff, count - rule.limit],
          );

          const delay = Number(boundary.rows[0]?.retry_after_ms);

          if (boundary.rows.length !== 1 || !Number.isSafeInteger(delay) || delay <= 0) {
            throw new Error('Invalid rate-limit retry boundary');
          }

          retryAfterMs = Math.max(retryAfterMs, delay);
        }
      }

      if (retryAfterMs > 0) {
        return {
          allowed: false,
          retryAfterMs,
        };
      }

      for (const rule of ordered) {
        const inserted = await transaction.query(
          `
            INSERT INTO public.auth_rate_limit_events (
              scope,
              key_hash,
              occurred_at
            )
            VALUES ($1, $2, $3)
          `,
          [rule.scope, rule.key, databaseNow],
        );

        if (inserted.rowCount !== 1) {
          throw new Error('Rate-limit event insertion rejected');
        }
      }

      return {
        allowed: true,
        retryAfterMs: 0,
      };
    });
  }

  async deleteExpired(cutoff: Date): Promise<number> {
    assertDate(cutoff);

    const result = await this.database.query(
      `
        DELETE FROM public.auth_rate_limit_events
        WHERE occurred_at < $1::timestamptz
      `,
      [cutoff],
    );

    return result.rowCount ?? 0;
  }
}
