import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

import { EmailSchema, OtpCodeSchema } from '@xie-library/shared';

import { AUTH_CONFIG } from '../constants.js';

export function generateOtp(): string {
  const upperBound = 10 ** AUTH_CONFIG.OTP.DIGITS;

  return randomInt(0, upperBound).toString().padStart(AUTH_CONFIG.OTP.DIGITS, '0');
}

export function hashOtp(email: string, code: string, secret: string): string {
  const normalizedEmail = EmailSchema.parse(email);
  const validatedCode = OtpCodeSchema.parse(code);

  if (!/^[a-fA-F0-9]{64}$/.test(secret)) {
    throw new Error('Invalid OTP HMAC secret');
  }

  const payload = JSON.stringify(['xie-library-email-otp-v1', normalizedEmail, validatedCode]);

  return createHmac(AUTH_CONFIG.CRYPTO.HASH_ALGORITHM, Buffer.from(secret, 'hex'))
    .update(payload, 'utf8')
    .digest('hex');
}

export function verifyOtp(
  email: string,
  code: string,
  expectedHash: string,
  secret: string,
): boolean {
  if (
    !EmailSchema.safeParse(email).success ||
    !OtpCodeSchema.safeParse(code).success ||
    !/^[a-fA-F0-9]{64}$/.test(expectedHash)
  ) {
    return false;
  }

  const actual = Buffer.from(hashOtp(email, code, secret), 'hex');

  const expected = Buffer.from(expectedHash, 'hex');

  return timingSafeEqual(actual, expected);
}
