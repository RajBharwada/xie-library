import { describe, expect, it } from 'vitest';

import {
  generateToken,
  hashToken,
  isValidToken,
  verifyToken,
} from '../../src/auth/crypto/tokens.js';

describe('Token utilities', () => {
  it('generates a 43-character token', () => {
    expect(generateToken()).toHaveLength(43);
  });

  it('generates valid Base64URL tokens', () => {
    expect(isValidToken(generateToken())).toBe(true);
  });

  it('generates distinct tokens', () => {
    const tokens = Array.from({ length: 1000 }, () => generateToken());

    expect(new Set(tokens).size).toBe(1000);
  });

  it('produces a SHA-256 hexadecimal digest', () => {
    expect(hashToken(generateToken())).toMatch(/^[a-f0-9]{64}$/);
  });

  it('hashes identical tokens consistently', () => {
    const token = generateToken();

    expect(hashToken(token)).toBe(hashToken(token));
  });

  it('produces different hashes for different tokens', () => {
    expect(hashToken(generateToken())).not.toBe(hashToken(generateToken()));
  });

  it('verifies the correct token', () => {
    const token = generateToken();

    expect(verifyToken(token, hashToken(token))).toBe(true);
  });

  it('rejects an incorrect token', () => {
    expect(verifyToken(generateToken(), hashToken(generateToken()))).toBe(false);
  });

  it.each(['', 'short', 'a'.repeat(44), '!'.repeat(43)])('rejects malformed token %s', (token) => {
    expect(isValidToken(token)).toBe(false);
  });

  it('rejects malformed hashes', () => {
    expect(verifyToken(generateToken(), 'invalid-hash')).toBe(false);
  });

  it('refuses to hash malformed tokens', () => {
    expect(() => hashToken('invalid')).toThrow('Invalid token format');
  });
});
