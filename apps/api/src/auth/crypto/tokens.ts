import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { AUTH_CONFIG } from '../constants.js';

export function generateToken(): string {
  return randomBytes(AUTH_CONFIG.SESSION.TOKEN_BYTES).toString('base64url');
}

export function isValidToken(token: string): boolean {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return false;
  }

  const decoded = Buffer.from(token, 'base64url');

  return decoded.length === 32 && decoded.toString('base64url') === token;
}

export function hashToken(token: string): string {
  if (!isValidToken(token)) {
    throw new Error('Invalid token format');
  }

  return createHash(AUTH_CONFIG.CRYPTO.HASH_ALGORITHM).update(token, 'utf8').digest('hex');
}

export function verifyToken(token: string, expectedHash: string): boolean {
  if (!isValidToken(token) || !/^[a-fA-F0-9]{64}$/.test(expectedHash)) {
    return false;
  }

  const actual = Buffer.from(hashToken(token), 'hex');

  const expected = Buffer.from(expectedHash, 'hex');

  return timingSafeEqual(actual, expected);
}
