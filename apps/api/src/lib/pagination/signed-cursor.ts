import { createHmac, timingSafeEqual } from 'node:crypto';

import { CursorSchema } from '@xie-library/shared';

import { AppError } from '../errors.js';

export type CursorPurpose = 'people-search' | 'visit-history';

function invalidCursor(): never {
  throw new AppError(400, 'VALIDATION_ERROR', 'Invalid pagination cursor');
}

function canonicalBase64Url(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    return invalidCursor();
  }

  const bytes = Buffer.from(value, 'base64url');

  if (bytes.toString('base64url') !== value) {
    return invalidCursor();
  }

  return bytes;
}

export class SignedCursorCodec {
  private readonly key: Buffer;

  constructor(
    secret: string,
    private readonly purpose: CursorPurpose,
  ) {
    if (!/^[a-fA-F0-9]{64}$/.test(secret)) {
      throw new Error('INVALID_CURSOR_SIGNING_SECRET');
    }

    this.key = createHmac('sha256', Buffer.from(secret, 'hex'))
      .update(`xie-library:pagination:v1:${purpose}`, 'utf8')
      .digest();
  }

  private signature(payload: string): Buffer {
    return createHmac('sha256', this.key)
      .update(JSON.stringify(['xie-library-signed-cursor-v1', this.purpose, payload]), 'utf8')
      .digest();
  }

  encode(payload: string): string {
    canonicalBase64Url(payload);

    const signature = this.signature(payload).toString('base64url');

    return CursorSchema.parse(`${payload}.${signature}`);
  }

  decode(cursor: string): string {
    if (!CursorSchema.safeParse(cursor).success) {
      return invalidCursor();
    }

    const segments = cursor.split('.');

    if (segments.length !== 2) {
      return invalidCursor();
    }

    const [payload, signature] = segments;

    if (payload === undefined || signature === undefined || signature.length !== 43) {
      return invalidCursor();
    }

    canonicalBase64Url(payload);

    const received = canonicalBase64Url(signature);

    const expected = this.signature(payload);

    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      return invalidCursor();
    }

    return payload;
  }
}
