import { describe, expect, it } from 'vitest';

import { SignedCursorCodec } from '../../src/lib/pagination/signed-cursor.js';

const secret = 'ab'.repeat(32);

const payload = Buffer.from(
  JSON.stringify({
    v: 1,
    after: 'TEST-001',
  }),
).toString('base64url');

function setup() {
  return new SignedCursorCodec(secret, 'people-search');
}

describe('SignedCursorCodec', () => {
  it('authenticates and decodes valid cursors', () => {
    const codec = setup();

    expect(codec.decode(codec.encode(payload))).toBe(payload);
  });

  it('produces deterministic signatures', () => {
    expect(setup().encode(payload)).toBe(setup().encode(payload));
  });

  it('rejects unsigned cursors', () => {
    expect(() => setup().decode(payload)).toThrow('Invalid pagination cursor');
  });

  it('rejects modified payloads', () => {
    const codec = setup();

    const signature = codec.encode(payload).split('.')[1];

    const modified = Buffer.from(
      JSON.stringify({
        v: 1,
        after: 'TEST-999',
      }),
    ).toString('base64url');

    expect(() => codec.decode(`${modified}.${signature}`)).toThrow('Invalid pagination cursor');
  });

  it('rejects modified signatures', () => {
    const codec = setup();

    const cursor = codec.encode(payload);

    const [body, signature] = cursor.split('.');

    const replacement = signature?.startsWith('A') ? 'B' : 'A';

    expect(() => codec.decode(`${body}.${replacement}${signature?.slice(1)}`)).toThrow(
      'Invalid pagination cursor',
    );
  });

  it('rejects cursors signed with another secret', () => {
    const other = new SignedCursorCodec('cd'.repeat(32), 'people-search');

    expect(() => setup().decode(other.encode(payload))).toThrow('Invalid pagination cursor');
  });

  it('separates people and visit cursor purposes', () => {
    const other = new SignedCursorCodec(secret, 'visit-history');

    expect(() => setup().decode(other.encode(payload))).toThrow('Invalid pagination cursor');
  });

  it('rejects padded payload encodings', () => {
    expect(() => setup().encode(`${payload}=`)).toThrow();
  });

  it('rejects padded signatures', () => {
    const codec = setup();

    expect(() => codec.decode(`${codec.encode(payload)}=`)).toThrow('Invalid pagination cursor');
  });

  it.each(['', '.', 'a.b.c', 'a.', '.b', 'a.b', 'a+/b.c', 'a'.repeat(2049)])(
    'rejects malformed cursor %s',
    (cursor) => {
      expect(() => setup().decode(cursor)).toThrow('Invalid pagination cursor');
    },
  );

  it.each(['', 'secret', 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64)])(
    'rejects invalid signing configuration',
    (value) => {
      expect(() => new SignedCursorCodec(value, 'people-search')).toThrow(
        'INVALID_CURSOR_SIGNING_SECRET',
      );
    },
  );

  it('accepts equivalent uppercase hexadecimal secrets', () => {
    const uppercase = new SignedCursorCodec(secret.toUpperCase(), 'people-search');

    expect(uppercase.encode(payload)).toBe(setup().encode(payload));
  });
});
