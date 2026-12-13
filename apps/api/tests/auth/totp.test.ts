import { describe, expect, it } from 'vitest';

import {
  decodeTotpSecret,
  generateTotpCode,
  totpStep,
  verifyTotpCode,
} from '../../src/auth/crypto/totp.js';

// Public RFC test fixture. Never use as a real account secret.
const encoded = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

const secret = Buffer.from('12345678901234567890', 'ascii');

const now = new Date('2026-01-01T00:00:00.000Z');

describe('TOTP RFC 6238 compatibility', () => {
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('matches SHA-1 reference vector at %s', (seconds, expected) => {
    const time = new Date(seconds * 1000);

    expect(generateTotpCode(secret, totpStep(time), 8)).toBe(expected);
  });

  it('decodes the canonical Base32 reference secret', () => {
    expect(decodeTotpSecret(encoded)).toEqual(secret);
  });

  it('preserves leading zeros in six-digit codes', () => {
    expect(generateTotpCode(secret, 37037036n)).toBe('081804');
  });
});

describe('TOTP input validation', () => {
  it.each([
    '',
    'ABC',
    encoded.toLowerCase(),
    encoded + '=',
    encoded + '!',
    encoded + ' ',
    encoded + 'B',
    'A'.repeat(129),
  ])('rejects malformed secret encoding', (value) => {
    expect(() => decodeTotpSecret(value)).toThrow();
  });

  it.each([new Date(Number.NaN), new Date(-1)])('rejects invalid timestamps', (time) => {
    expect(() => totpStep(time)).toThrow();
  });

  it('rejects negative counters', () => {
    expect(() => generateTotpCode(secret, -1n)).toThrow();
  });

  it('rejects counters exceeding 64 bits', () => {
    expect(() => generateTotpCode(secret, 1n << 64n)).toThrow();
  });

  it('rejects insufficient secret material', () => {
    expect(() => generateTotpCode(Buffer.alloc(8), 1n)).toThrow();
  });

  it.each(['', '12345', '1234567', 'abcdef', ' 123456', '123456 '])(
    'rejects malformed verification codes',
    (code) => {
      expect(verifyTotpCode(encoded, code, now, null)).toEqual({ kind: 'invalid' });
    },
  );
});

describe('TOTP time windows and replay protection', () => {
  it('changes the counter at the exact 30-second boundary', () => {
    expect(totpStep(new Date(29999))).toBe(0n);
    expect(totpStep(new Date(30000))).toBe(1n);
    expect(totpStep(new Date(59999))).toBe(1n);
    expect(totpStep(new Date(60000))).toBe(2n);
  });

  it.each([-1, 0, 1])('accepts permitted counter offset %s', (offset) => {
    const step = totpStep(now) + BigInt(offset);

    const code = generateTotpCode(secret, step);

    expect(verifyTotpCode(encoded, code, now, null)).toEqual({
      kind: 'verified',
      step,
    });
  });

  it.each([-2, 2])('rejects counter offset outside the permitted window: %s', (offset) => {
    const code = generateTotpCode(secret, totpStep(now) + BigInt(offset));

    expect(verifyTotpCode(encoded, code, now, null)).toEqual({ kind: 'invalid' });
  });

  it('rejects reuse of an already accepted counter', () => {
    const step = totpStep(now);

    const code = generateTotpCode(secret, step);

    expect(verifyTotpCode(encoded, code, now, step)).toEqual({ kind: 'replayed' });
  });

  it('rejects a counter older than the accepted counter', () => {
    const step = totpStep(now);

    const code = generateTotpCode(secret, step - 1n);

    expect(verifyTotpCode(encoded, code, now, step)).toEqual({ kind: 'replayed' });
  });

  it('accepts a strictly newer counter', () => {
    const step = totpStep(now);

    const code = generateTotpCode(secret, step);

    expect(verifyTotpCode(encoded, code, now, step - 1n)).toEqual({
      kind: 'verified',
      step,
    });
  });

  it('handles the first Unix time step without underflow', () => {
    const code = generateTotpCode(secret, 0n);

    expect(verifyTotpCode(encoded, code, new Date(0), null)).toEqual({
      kind: 'verified',
      step: 0n,
    });
  });

  it('rejects a malformed persisted replay counter', () => {
    const code = generateTotpCode(secret, totpStep(now));

    expect(() => verifyTotpCode(encoded, code, now, -1n)).toThrow();
  });
});
