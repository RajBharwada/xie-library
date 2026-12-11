import { timingSafeEqual } from 'node:crypto';

import type {
  OtpRecord,
  OtpIssueInput,
  OtpIssueResult,
  OtpConsumeInput,
  OtpConsumeResult,
  OtpRepository,
} from '../../src/auth/repositories/otp.repository.js';

interface StoredOtp extends OtpRecord {
  cooldownUntil: number;
}

function getTimestamp(value: Date): number {
  const timestamp = value.getTime();

  if (!Number.isFinite(timestamp)) {
    throw new Error('Invalid OTP timestamp');
  }

  return timestamp;
}

function isValidHash(value: string): boolean {
  return /^[a-fA-F0-9]{64}$/.test(value);
}

function hashesMatch(first: string, second: string): boolean {
  if (!isValidHash(first) || !isValidHash(second)) {
    return false;
  }

  return timingSafeEqual(Buffer.from(first, 'hex'), Buffer.from(second, 'hex'));
}

export class InMemoryOtpRepository implements OtpRepository {
  private readonly records = new Map<string, StoredOtp>();

  async issue(input: OtpIssueInput): Promise<OtpIssueResult> {
    const issuedAt = getTimestamp(input.issuedAt);

    const expiresAt = getTimestamp(input.expiresAt);

    if (
      !input.email ||
      !input.staffId ||
      !input.issuanceId ||
      !isValidHash(input.codeHash) ||
      expiresAt <= issuedAt ||
      !Number.isSafeInteger(input.cooldownMs) ||
      input.cooldownMs <= 0 ||
      input.cooldownMs > expiresAt - issuedAt
    ) {
      throw new Error('Invalid OTP issuance input');
    }

    const current = this.records.get(input.email);

    if (current && issuedAt < current.cooldownUntil) {
      return 'cooldown_active';
    }

    this.records.set(input.email, {
      issuanceId: input.issuanceId,
      staffId: input.staffId,
      email: input.email,
      codeHash: input.codeHash,

      issuedAt: new Date(issuedAt),
      expiresAt: new Date(expiresAt),

      attempts: 0,
      used: false,
      invalidatedAt: null,

      cooldownUntil: issuedAt + input.cooldownMs,
    });

    return 'issued';
  }

  async consume(input: OtpConsumeInput): Promise<OtpConsumeResult> {
    const now = getTimestamp(input.now);

    if (
      !Number.isSafeInteger(input.maxAttempts) ||
      input.maxAttempts <= 0 ||
      !isValidHash(input.candidateHash)
    ) {
      throw new Error('Invalid OTP consumption input');
    }

    const record = this.records.get(input.email);

    if (!record || record.staffId !== input.staffId) {
      return 'invalid';
    }

    if (now < record.issuedAt.getTime()) {
      return 'invalid';
    }

    if (record.invalidatedAt !== null) {
      return 'invalidated';
    }

    if (record.used) {
      return 'already_used';
    }

    if (now >= record.expiresAt.getTime()) {
      return 'expired';
    }

    if (record.attempts >= input.maxAttempts) {
      return 'attempts_exceeded';
    }

    if (!hashesMatch(record.codeHash, input.candidateHash)) {
      record.attempts += 1;

      return 'invalid';
    }

    record.used = true;

    return 'consumed';
  }

  async invalidateIfCurrent(email: string, issuanceId: string, now: Date): Promise<boolean> {
    const timestamp = getTimestamp(now);

    const record = this.records.get(email);

    if (
      !record ||
      record.issuanceId !== issuanceId ||
      record.used ||
      record.invalidatedAt !== null
    ) {
      return false;
    }

    if (timestamp < record.issuedAt.getTime()) {
      return false;
    }

    record.invalidatedAt = new Date(timestamp);

    return true;
  }

  async deleteExpired(now: Date): Promise<number> {
    const timestamp = getTimestamp(now);

    let deleted = 0;

    for (const [email, record] of this.records) {
      if (timestamp >= record.expiresAt.getTime() && timestamp >= record.cooldownUntil) {
        this.records.delete(email);

        deleted += 1;
      }
    }

    return deleted;
  }

  inspect(email: string): OtpRecord | null {
    const record = this.records.get(email);

    if (!record) {
      return null;
    }

    return {
      issuanceId: record.issuanceId,
      staffId: record.staffId,
      email: record.email,
      codeHash: record.codeHash,

      issuedAt: new Date(record.issuedAt.getTime()),

      expiresAt: new Date(record.expiresAt.getTime()),

      attempts: record.attempts,
      used: record.used,

      invalidatedAt: record.invalidatedAt ? new Date(record.invalidatedAt.getTime()) : null,
    };
  }
}
