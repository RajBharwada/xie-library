import { describe, expect, it } from 'vitest';

import { decryptSecret, encryptSecret } from '../../src/auth/crypto/encryption.js';

const key = 'a'.repeat(64);
const context = 'staff-totp:test-user';
const plaintext = 'SYNTHETIC-TOTP-SECRET';

describe('Encryption utilities', () => {
  it('encrypts and decrypts a secret', () => {
    const encrypted = encryptSecret(plaintext, key, context);

    expect(decryptSecret(encrypted, key, context)).toBe(plaintext);
  });

  it('does not expose plaintext', () => {
    expect(encryptSecret(plaintext, key, context)).not.toContain(plaintext);
  });

  it('uses a different IV for each encryption', () => {
    expect(encryptSecret(plaintext, key, context)).not.toBe(encryptSecret(plaintext, key, context));
  });

  it('rejects incorrect encryption keys', () => {
    const encrypted = encryptSecret(plaintext, key, context);

    expect(() => decryptSecret(encrypted, 'b'.repeat(64), context)).toThrow(
      'Secret decryption failed',
    );
  });

  it('rejects incorrect authentication context', () => {
    const encrypted = encryptSecret(plaintext, key, context);

    expect(() => decryptSecret(encrypted, key, 'staff-totp:other-user')).toThrow(
      'Secret decryption failed',
    );
  });

  it('rejects tampered ciphertext', () => {
    const encrypted = encryptSecret(plaintext, key, context);

    const last = encrypted.slice(-1);
    const tampered = encrypted.slice(0, -1) + (last === '0' ? '1' : '0');

    expect(() => decryptSecret(tampered, key, context)).toThrow('Secret decryption failed');
  });

  it('rejects tampered authentication tags', () => {
    const encrypted = encryptSecret(plaintext, key, context);

    const parts = encrypted.split(':');

    parts[2] = '0'.repeat(32);

    expect(() => decryptSecret(parts.join(':'), key, context)).toThrow('Secret decryption failed');
  });

  it('rejects malformed encrypted data', () => {
    expect(() => decryptSecret('invalid', key, context)).toThrow('Secret decryption failed');
  });

  it('rejects invalid encryption keys', () => {
    expect(() => encryptSecret(plaintext, 'invalid', context)).toThrow('Invalid encryption key');
  });

  it('rejects empty plaintext', () => {
    expect(() => encryptSecret('', key, context)).toThrow('Invalid encryption input');
  });

  it('rejects empty authentication context', () => {
    expect(() => encryptSecret(plaintext, key, '')).toThrow('Invalid encryption input');
  });
});
