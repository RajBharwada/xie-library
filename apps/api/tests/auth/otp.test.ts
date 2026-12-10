import { describe, expect, it } from 'vitest';

import { generateOtp, hashOtp, verifyOtp } from '../../src/auth/crypto/otp.js';

const email = 'faculty@example.com';
const secret = 'a'.repeat(64);
const code = '012345';

describe('OTP utilities', () => {
  it('generates six-digit codes', () => {
    expect(generateOtp()).toMatch(/^[0-9]{6}$/);
  });

  it('generates valid codes repeatedly', () => {
    for (let index = 0; index < 1000; index++) {
      expect(generateOtp()).toMatch(/^[0-9]{6}$/);
    }
  });

  it('produces a hexadecimal HMAC digest', () => {
    expect(hashOtp(email, code, secret)).toMatch(/^[a-f0-9]{64}$/);
  });

  it('verifies the correct OTP', () => {
    const hash = hashOtp(email, code, secret);

    expect(verifyOtp(email, code, hash, secret)).toBe(true);
  });

  it('rejects incorrect OTPs', () => {
    const hash = hashOtp(email, code, secret);

    expect(verifyOtp(email, '999999', hash, secret)).toBe(false);
  });

  it('binds OTPs to the email address', () => {
    const hash = hashOtp(email, code, secret);

    expect(verifyOtp('other@example.com', code, hash, secret)).toBe(false);
  });

  it('normalizes email addresses', () => {
    expect(hashOtp(' FACULTY@EXAMPLE.COM ', code, secret)).toBe(hashOtp(email, code, secret));
  });

  it('rejects an incorrect HMAC secret', () => {
    const hash = hashOtp(email, code, secret);

    expect(verifyOtp(email, code, hash, 'b'.repeat(64))).toBe(false);
  });

  it('rejects malformed OTPs', () => {
    const hash = hashOtp(email, code, secret);

    expect(verifyOtp(email, 'abc', hash, secret)).toBe(false);
  });

  it('rejects malformed hashes', () => {
    expect(verifyOtp(email, code, 'invalid', secret)).toBe(false);
  });

  it('rejects invalid HMAC keys', () => {
    expect(() => hashOtp(email, code, 'invalid')).toThrow('Invalid OTP HMAC secret');
  });
});
