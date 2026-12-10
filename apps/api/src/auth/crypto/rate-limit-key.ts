import { createHmac } from 'node:crypto';

import type { AuthRateLimitScope } from '../repositories/rate-limit.repository.js';

export function deriveRateLimitKey(secret: string): Buffer {
  if (!/^[a-fA-F0-9]{64}$/.test(secret)) {
    throw new Error('Invalid rate-limit secret');
  }

  return createHmac('sha256', Buffer.from(secret, 'hex'))
    .update('xie-library-auth-rate-limit-key-v1')
    .digest();
}

export function hashRateLimitIdentifier(
  scope: AuthRateLimitScope,
  identifier: string,
  key: Buffer,
): string {
  if (key.length !== 32) {
    throw new Error('Invalid rate-limit key');
  }

  if (identifier.length === 0) {
    throw new Error('Invalid rate-limit identifier');
  }

  const payload = JSON.stringify(['xie-library-auth-rate-limit-v1', scope, identifier]);

  return createHmac('sha256', key).update(payload, 'utf8').digest('hex');
}
