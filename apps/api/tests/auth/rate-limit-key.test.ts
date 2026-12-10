import { describe, expect, it } from 'vitest';

import {
  deriveRateLimitKey,
  hashRateLimitIdentifier,
} from '../../src/auth/crypto/rate-limit-key.js';

const SECRET = 'a'.repeat(64);
const EMAIL = 'faculty-test@xavier.ac.in';

describe('deriveRateLimitKey', () => {
  it('derives a 32-byte key', () => {
    expect(deriveRateLimitKey(SECRET)).toHaveLength(32);
  });

  it('is deterministic', () => {
    expect(deriveRateLimitKey(SECRET)).toEqual(deriveRateLimitKey(SECRET));
  });

  it('separates the derived key from the original secret', () => {
    expect(deriveRateLimitKey(SECRET)).not.toEqual(Buffer.from(SECRET, 'hex'));
  });

  it('produces different keys for different secrets', () => {
    expect(deriveRateLimitKey(SECRET)).not.toEqual(deriveRateLimitKey('b'.repeat(64)));
  });

  it.each(['', 'abc', 'g'.repeat(64), 'a'.repeat(63), 'a'.repeat(65)])(
    'rejects invalid secret %#',
    (secret) => {
      expect(() => deriveRateLimitKey(secret)).toThrow();
    },
  );
});

describe('hashRateLimitIdentifier', () => {
  const key = deriveRateLimitKey(SECRET);

  it('returns a hexadecimal SHA-256 digest', () => {
    expect(hashRateLimitIdentifier('otp_request_email', EMAIL, key)).toMatch(/^[a-f0-9]{64}$/);
  });

  it('is deterministic', () => {
    const first = hashRateLimitIdentifier('otp_request_email', EMAIL, key);

    const second = hashRateLimitIdentifier('otp_request_email', EMAIL, key);

    expect(first).toBe(second);
  });

  it('separates request and verification scopes', () => {
    expect(hashRateLimitIdentifier('otp_request_email', EMAIL, key)).not.toBe(
      hashRateLimitIdentifier('otp_verify_email', EMAIL, key),
    );
  });

  it('separates different identifiers', () => {
    expect(hashRateLimitIdentifier('otp_request_email', EMAIL, key)).not.toBe(
      hashRateLimitIdentifier('otp_request_email', 'other@example.com', key),
    );
  });

  it('separates different cryptographic keys', () => {
    expect(hashRateLimitIdentifier('otp_request_email', EMAIL, key)).not.toBe(
      hashRateLimitIdentifier('otp_request_email', EMAIL, deriveRateLimitKey('b'.repeat(64))),
    );
  });

  it('rejects an empty identifier', () => {
    expect(() => hashRateLimitIdentifier('otp_request_email', '', key)).toThrow();
  });

  it('rejects an invalid key length', () => {
    expect(() => hashRateLimitIdentifier('otp_request_email', EMAIL, Buffer.alloc(16))).toThrow();
  });
});
