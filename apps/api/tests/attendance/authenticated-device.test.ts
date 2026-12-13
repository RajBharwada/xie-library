import { describe, expect, it } from 'vitest';

import type { FastifyRequest } from 'fastify';

import type { AuthContext } from '../../src/auth/types/context.js';

import { hashToken } from '../../src/auth/crypto/tokens.js';

import { requireAuthenticatedAttendanceDevice } from '../../src/attendance/authenticated-device.js';

const deviceId = '10000000-0000-4000-8000-000000000001';

const token = Buffer.alloc(32, 7).toString('base64url');

const authorization = `Bearer ${token}`;

const kiosk: AuthContext = {
  kind: 'kiosk',
  deviceId,
  deviceName: 'Test kiosk',
};

function request(
  auth: AuthContext,
  header: string | undefined = authorization,
  rawHeaders: string[] = ['Authorization', authorization],
): FastifyRequest {
  return {
    auth,
    headers: {
      authorization: header,
    },
    raw: {
      rawHeaders,
    },
  } as unknown as FastifyRequest;
}

describe('authenticated attendance device', () => {
  it('derives device identity from authenticated context', () => {
    expect(requireAuthenticatedAttendanceDevice(request(kiosk))).toEqual({
      deviceId,
      credentialHash: hashToken(token),
    });
  });

  it('does not return the raw credential', () => {
    const result = requireAuthenticatedAttendanceDevice(request(kiosk));

    expect(JSON.stringify(result)).not.toContain(token);
  });

  it('rejects anonymous requests', () => {
    expect(() => requireAuthenticatedAttendanceDevice(request({ kind: 'anonymous' }))).toThrow(
      'Authentication required',
    );
  });

  it('rejects malformed credentials', () => {
    expect(() => requireAuthenticatedAttendanceDevice(request(kiosk, 'Bearer invalid'))).toThrow(
      'Authentication required',
    );
  });

  it('rejects missing authorization headers', () => {
    expect(() => requireAuthenticatedAttendanceDevice(request(kiosk, '', []))).toThrow(
      'Authentication required',
    );
  });

  it('rejects duplicate authorization headers', () => {
    expect(() =>
      requireAuthenticatedAttendanceDevice(
        request(kiosk, authorization, [
          'Authorization',
          authorization,
          'authorization',
          authorization,
        ]),
      ),
    ).toThrow('Authentication required');
  });

  it('accepts case-insensitive authorization header names', () => {
    expect(
      requireAuthenticatedAttendanceDevice(
        request(kiosk, authorization, ['AUTHORIZATION', authorization]),
      ),
    ).toEqual({
      deviceId,
      credentialHash: hashToken(token),
    });
  });

  it('binds a different valid credential to a different hash', () => {
    const replacement = Buffer.alloc(32, 8).toString('base64url');

    const header = `Bearer ${replacement}`;

    const result = requireAuthenticatedAttendanceDevice(
      request(kiosk, header, ['Authorization', header]),
    );

    expect(result.deviceId).toBe(deviceId);

    expect(result.credentialHash).toBe(hashToken(replacement));

    expect(result.credentialHash).not.toBe(hashToken(token));
  });
});
