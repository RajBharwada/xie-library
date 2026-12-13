import { createHmac, timingSafeEqual } from 'node:crypto';

import { AUTH_CONFIG } from '../constants.js';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const MAX_COUNTER = (1n << 64n) - 1n;

export function decodeTotpSecret(secret: string): Buffer {
  if (
    typeof secret !== 'string' ||
    secret.length < 26 ||
    secret.length > 128 ||
    !/^[A-Z2-7]+$/.test(secret)
  ) {
    throw new Error('Invalid TOTP secret');
  }

  let accumulator = 0;
  let bits = 0;

  const bytes: number[] = [];

  for (const character of secret) {
    const value = BASE32.indexOf(character);

    accumulator = (accumulator << 5) | value;
    bits += 5;

    if (bits >= 8) {
      bits -= 8;

      bytes.push((accumulator >>> bits) & 0xff);

      accumulator &= (1 << bits) - 1;
    }
  }

  if (accumulator !== 0 || bits >= 5 || bytes.length < 16 || bytes.length > 80) {
    throw new Error('Invalid TOTP secret encoding');
  }

  return Buffer.from(bytes);
}

export function totpStep(now: Date): bigint {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || now.getTime() < 0) {
    throw new Error('Invalid TOTP timestamp');
  }

  return BigInt(Math.floor(now.getTime() / (AUTH_CONFIG.TOTP.PERIOD_SECONDS * 1000)));
}

function assertStep(step: bigint): void {
  if (typeof step !== 'bigint' || step < 0n || step > MAX_COUNTER) {
    throw new Error('Invalid TOTP counter');
  }
}

export function generateTotpCode(
  secret: Buffer,
  step: bigint,
  digits: 6 | 8 = AUTH_CONFIG.TOTP.DIGITS,
): string {
  assertStep(step);

  if (
    !Buffer.isBuffer(secret) ||
    secret.length < 16 ||
    secret.length > 80 ||
    (digits !== 6 && digits !== 8)
  ) {
    throw new Error('Invalid TOTP parameters');
  }

  const counter = Buffer.alloc(8);

  counter.writeBigUInt64BE(step);

  // HMAC-SHA-1 is used for RFC 4226/6238
  // authenticator compatibility, not password hashing.
  const digest = createHmac('sha1', secret).update(counter).digest();

  const offset = digest.readUInt8(digest.length - 1) & 0x0f;

  const binary = digest.readUInt32BE(offset) & 0x7fffffff;

  return String(binary % 10 ** digits).padStart(digits, '0');
}

export type TotpVerificationResult =
  { kind: 'verified'; step: bigint } | { kind: 'invalid' } | { kind: 'replayed' };

export function verifyTotpCode(
  encodedSecret: string,
  candidate: string,
  now: Date,
  lastUsedStep: bigint | null,
): TotpVerificationResult {
  if (typeof candidate !== 'string' || !/^[0-9]{6}$/.test(candidate)) {
    return { kind: 'invalid' };
  }

  if (lastUsedStep !== null) {
    assertStep(lastUsedStep);
  }

  const current = totpStep(now);

  const secret = decodeTotpSecret(encodedSecret);

  const supplied = Buffer.from(candidate, 'ascii');

  let matchedStep: bigint | null = null;

  try {
    for (let offset = -AUTH_CONFIG.TOTP.WINDOW; offset <= AUTH_CONFIG.TOTP.WINDOW; offset += 1) {
      const step = current + BigInt(offset);

      if (step < 0n || step > MAX_COUNTER) {
        continue;
      }

      const expected = Buffer.from(generateTotpCode(secret, step), 'ascii');

      const matches = timingSafeEqual(supplied, expected);

      if (matches && (matchedStep === null || step > matchedStep)) {
        matchedStep = step;
      }
    }
  } finally {
    secret.fill(0);
  }

  if (matchedStep === null) {
    return { kind: 'invalid' };
  }

  if (lastUsedStep !== null && matchedStep <= lastUsedStep) {
    return { kind: 'replayed' };
  }

  return {
    kind: 'verified',
    step: matchedStep,
  };
}
