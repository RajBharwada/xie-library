export interface OtpRecord {
  email: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  used: boolean;
}

export type OtpConsumeResult =
  'consumed' | 'invalid' | 'expired' | 'attempts_exceeded' | 'already_used';

export interface OtpRepository {
  replace(record: OtpRecord): Promise<void>;

  consume(
    email: string,
    candidateHash: string,
    now: Date,
    maxAttempts: number,
  ): Promise<OtpConsumeResult>;

  deleteExpired(now: Date): Promise<number>;
}
