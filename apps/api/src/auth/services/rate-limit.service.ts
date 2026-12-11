import { isIP } from 'node:net';

import { EmailSchema } from '@xie-library/shared';

import { AUTH_CONFIG } from '../constants.js';

import { deriveRateLimitKey, hashRateLimitIdentifier } from '../crypto/rate-limit-key.js';

import type {
  AuthRateLimitRepository,
  AuthRateLimitScope,
  RateLimitResult,
} from '../repositories/rate-limit.repository.js';

type AuthOperation = 'request' | 'verify';

export class AuthRateLimitService {
  private readonly key: Buffer;

  constructor(
    private readonly repository: AuthRateLimitRepository,
    secret: string,
  ) {
    this.key = deriveRateLimitKey(secret);
  }

  async checkRequest(email: string, ip: string, now: Date = new Date()): Promise<RateLimitResult> {
    return this.check('request', email, ip, now);
  }

  async checkVerification(
    email: string,
    ip: string,
    now: Date = new Date(),
  ): Promise<RateLimitResult> {
    return this.check('verify', email, ip, now);
  }

  private normalizeIp(ip: string): string {
    const value = ip.trim().toLowerCase();

    const version = isIP(value);

    if (version === 4) {
      return value;
    }

    if (version === 6) {
      if (value.includes('%')) {
        throw new Error('Invalid client IP address');
      }

      const normalized = new URL(`http://[${value}]/`).hostname.slice(1, -1);

      const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(normalized);

      if (mapped?.[1] && mapped[2]) {
        const high = Number.parseInt(mapped[1], 16);
        const low = Number.parseInt(mapped[2], 16);

        return [high >> 8, high & 255, low >> 8, low & 255].join('.');
      }

      return normalized;
    }

    throw new Error('Invalid client IP address');
  }

  private async check(
    operation: AuthOperation,
    email: string,
    ip: string,
    now: Date,
  ): Promise<RateLimitResult> {
    const normalizedEmail = EmailSchema.parse(email);
    const normalizedIp = this.normalizeIp(ip);

    if (!Number.isFinite(now.getTime())) {
      throw new Error('Invalid rate-limit timestamp');
    }

    const config = AUTH_CONFIG.OTP;

    const ipScope: AuthRateLimitScope =
      operation === 'request' ? 'otp_request_ip' : 'otp_verify_ip';

    const emailScope: AuthRateLimitScope =
      operation === 'request' ? 'otp_request_email' : 'otp_verify_email';

    const ipLimit =
      operation === 'request' ? config.MAX_REQUESTS_PER_IP : config.MAX_VERIFICATIONS_PER_IP;

    const emailLimit =
      operation === 'request' ? config.MAX_REQUESTS_PER_EMAIL : config.MAX_VERIFICATIONS_PER_EMAIL;

    const ipResult = await this.repository.consume(
      [
        {
          scope: ipScope,
          key: hashRateLimitIdentifier(ipScope, normalizedIp, this.key),
          limit: ipLimit,
          windowMs: config.RATE_LIMIT_WINDOW_MS,
        },
      ],
      now,
    );

    if (!ipResult.allowed) {
      return ipResult;
    }

    return this.repository.consume(
      [
        {
          scope: emailScope,
          key: hashRateLimitIdentifier(emailScope, normalizedEmail, this.key),
          limit: emailLimit,
          windowMs: config.RATE_LIMIT_WINDOW_MS,
        },
      ],
      now,
    );
  }
}
