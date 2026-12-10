import type {
  AuthRateLimitRepository,
  RateLimitRule,
  RateLimitResult,
} from '../../src/auth/repositories/rate-limit.repository.js';

interface RateLimitEvent {
  scope: string;
  key: string;
  occurredAt: number;
}

export class InMemoryRateLimitRepository implements AuthRateLimitRepository {
  private events: RateLimitEvent[] = [];

  async consume(rules: readonly RateLimitRule[], now: Date): Promise<RateLimitResult> {
    const timestamp = now.getTime();

    if (rules.length === 0 || !Number.isFinite(timestamp)) {
      throw new Error('Invalid rate-limit operation');
    }

    const seen = new Set<string>();

    for (const rule of rules) {
      const identity = JSON.stringify([rule.scope, rule.key]);

      if (
        seen.has(identity) ||
        !Number.isSafeInteger(rule.limit) ||
        rule.limit <= 0 ||
        !Number.isSafeInteger(rule.windowMs) ||
        rule.windowMs <= 0 ||
        rule.key.length === 0
      ) {
        throw new Error('Invalid rate-limit rule');
      }

      seen.add(identity);
    }

    let retryAfterMs = 0;

    for (const rule of rules) {
      const cutoff = timestamp - rule.windowMs;

      const matching = this.events
        .filter(
          (event) =>
            event.scope === rule.scope && event.key === rule.key && event.occurredAt > cutoff,
        )
        .sort((a, b) => a.occurredAt - b.occurredAt);

      if (matching.length >= rule.limit) {
        const blockingEvent = matching[matching.length - rule.limit];

        if (!blockingEvent) {
          throw new Error('Invalid rate-limit state');
        }

        retryAfterMs = Math.max(retryAfterMs, blockingEvent.occurredAt + rule.windowMs - timestamp);
      }
    }

    if (retryAfterMs > 0) {
      return {
        allowed: false,
        retryAfterMs,
      };
    }

    for (const rule of rules) {
      this.events.push({
        scope: rule.scope,
        key: rule.key,
        occurredAt: timestamp,
      });
    }

    return {
      allowed: true,
      retryAfterMs: 0,
    };
  }

  async deleteExpired(cutoff: Date): Promise<number> {
    const timestamp = cutoff.getTime();

    if (!Number.isFinite(timestamp)) {
      throw new Error('Invalid cleanup timestamp');
    }

    const previousCount = this.events.length;

    this.events = this.events.filter((event) => event.occurredAt > timestamp);

    return previousCount - this.events.length;
  }
}
