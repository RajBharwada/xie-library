export type AuthRateLimitScope =
  'otp_request_email' | 'otp_request_ip' | 'otp_verify_email' | 'otp_verify_ip';

export interface RateLimitRule {
  scope: AuthRateLimitScope;
  key: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

export interface AuthRateLimitRepository {
  /**
   * Atomically checks all supplied rate-limit rules
   * against their rolling windows.
   *
   * If every rule permits the operation, records
   * one event against every rule.
   *
   * If any rule denies the operation, no events
   * are added and the operation is rejected.
   *
   * An empty rule set must be rejected.
   */
  consume(rules: readonly RateLimitRule[], now: Date): Promise<RateLimitResult>;

  /**
   * Deletes events older than the supplied cutoff.
   *
   * The caller must ensure the cutoff does not
   * remove events still needed by an active window.
   */
  deleteExpired(cutoff: Date): Promise<number>;
}
