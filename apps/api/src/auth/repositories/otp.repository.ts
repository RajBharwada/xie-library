export interface OtpRecord {
  issuanceId: string;
  staffId: string;
  email: string;
  codeHash: string;
  issuedAt: Date;
  expiresAt: Date;
  attempts: number;
  used: boolean;
  invalidatedAt: Date | null;
}

export interface OtpIssueInput {
  issuanceId: string;
  staffId: string;
  email: string;
  codeHash: string;
  issuedAt: Date;
  expiresAt: Date;
  cooldownMs: number;
}

export type OtpIssueResult = 'issued' | 'cooldown_active';

export interface OtpConsumeInput {
  staffId: string;
  email: string;
  candidateHash: string;
  now: Date;
  maxAttempts: number;
}

export type OtpConsumeResult =
  'consumed' | 'invalid' | 'expired' | 'attempts_exceeded' | 'already_used' | 'invalidated';

export interface OtpRepository {
  /**
   * Atomically checks the resend cooldown and creates
   * or replaces the current OTP.
   *
   * Successful replacement invalidates the previous code.
   * New records start with zero attempts, used=false,
   * and invalidatedAt=null.
   */
  issue(input: OtpIssueInput): Promise<OtpIssueResult>;

  /**
   * Atomically verifies and consumes the current OTP.
   *
   * Must enforce staff identity, expiration,
   * invalidation, usage and attempt limits.
   *
   * Incorrect codes increment the attempt counter.
   * Successful verification marks the code as used.
   */
  consume(input: OtpConsumeInput): Promise<OtpConsumeResult>;

  /**
   * Invalidates an OTP only if its issuance ID
   * still matches the current unused record.
   *
   * Returns false if the record was replaced,
   * consumed, invalidated or does not exist.
   */
  invalidateIfCurrent(email: string, issuanceId: string, now: Date): Promise<boolean>;

  /**
   * Deletes expired records after their resend
   * cooldown can no longer be affected.
   */
  deleteExpired(now: Date): Promise<number>;
}
