import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { AUTH_CONFIG } from '../constants.js';

const VERSION = 'v1';

function parseKey(key: string): Buffer {
  if (!/^[a-fA-F0-9]{64}$/.test(key)) {
    throw new Error('Invalid encryption key');
  }

  return Buffer.from(key, 'hex');
}

export function encryptSecret(plaintext: string, key: string, context: string): string {
  if (!plaintext || !context) {
    throw new Error('Invalid encryption input');
  }

  const iv = randomBytes(AUTH_CONFIG.CRYPTO.IV_BYTES);

  const cipher = createCipheriv(AUTH_CONFIG.CRYPTO.ENCRYPTION_ALGORITHM, parseKey(key), iv, {
    authTagLength: AUTH_CONFIG.CRYPTO.AUTH_TAG_BYTES,
  });

  cipher.setAAD(Buffer.from(`xie-library:${VERSION}:${context}`, 'utf8'));

  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);

  const authTag = cipher.getAuthTag();

  return [VERSION, iv.toString('hex'), authTag.toString('hex'), ciphertext.toString('hex')].join(
    ':',
  );
}

export function decryptSecret(encrypted: string, key: string, context: string): string {
  try {
    const parts = encrypted.split(':');

    if (parts.length !== 4 || !context) {
      throw new Error('Invalid encrypted format');
    }

    const [version, iv, authTag, ciphertext] = parts;

    if (
      version !== VERSION ||
      !iv ||
      !authTag ||
      !ciphertext ||
      !/^[a-fA-F0-9]{24}$/.test(iv) ||
      !/^[a-fA-F0-9]{32}$/.test(authTag) ||
      !/^(?:[a-fA-F0-9]{2})+$/.test(ciphertext)
    ) {
      throw new Error('Invalid encrypted format');
    }

    const decipher = createDecipheriv(
      AUTH_CONFIG.CRYPTO.ENCRYPTION_ALGORITHM,
      parseKey(key),
      Buffer.from(iv, 'hex'),
      {
        authTagLength: AUTH_CONFIG.CRYPTO.AUTH_TAG_BYTES,
      },
    );

    decipher.setAAD(Buffer.from(`xie-library:${VERSION}:${context}`, 'utf8'));

    decipher.setAuthTag(Buffer.from(authTag, 'hex'));

    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'hex')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new Error('Secret decryption failed');
  }
}
