import Fastify from 'fastify';

import type { FastifyInstance } from 'fastify';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OtpIssuanceService } from '../../src/auth/services/otp-issuance.service.js';

import { buildApp } from '../../src/app.js';

import { loadEnv } from '../../src/config/env.js';

import { registerAuthentication } from '../../src/middleware/authentication.js';

import { registerErrorHandler } from '../../src/middleware/error-handler.js';

import { registerSecurity } from '../../src/middleware/security.js';

import { authRoutes } from '../../src/routes/auth.js';

const ORIGIN = 'http://localhost:8080';

const EMAIL = 'faculty-test@xavier.ac.in';

const IP = '192.0.2.10';

const URL = '/api/auth/request-code';

const GENERIC_RESPONSE = {
  message: 'If the account is eligible, a verification code will be sent.',
} as const;

describe('Authentication HTTP routes', () => {
  let app: FastifyInstance;

  const requestCode = vi.fn<OtpIssuanceService['requestCode']>();

  beforeEach(async () => {
    requestCode.mockReset();

    requestCode.mockResolvedValue(GENERIC_RESPONSE);

    app = Fastify({
      logger: false,
      trustProxy: false,
    });

    registerErrorHandler(app);

    await registerSecurity(app);

    await registerAuthentication(app);

    await app.register(authRoutes, {
      prefix: '/api/auth',

      appOrigin: ORIGIN,

      issuance: {
        requestCode,
      },
    });

    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  function submit(
    payload: Record<string, unknown> = {
      email: EMAIL,
    },
    origin = ORIGIN,
  ) {
    return app.inject({
      method: 'POST',

      url: URL,

      remoteAddress: IP,

      headers: {
        origin,
      },

      payload,
    });
  }

  it('returns HTTP 200 for a valid request', async () => {
    const response = await submit();

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual(GENERIC_RESPONSE);
  });

  it('passes the normalized email and client IP', async () => {
    await submit({
      email: ` ${EMAIL.toUpperCase()} `,
    });

    expect(requestCode).toHaveBeenCalledExactlyOnceWith(EMAIL, IP);
  });

  it('returns the generic response for different email addresses', async () => {
    const first = await submit();

    const second = await submit({
      email: 'unknown@xavier.ac.in',
    });

    expect(first.statusCode).toBe(200);

    expect(second.statusCode).toBe(200);

    expect(first.json()).toEqual(second.json());
  });

  it.each([
    {},
    { email: '' },
    { email: 'invalid-email' },
    { email: 123 },
    { email: null },
    { email: ['test@example.com'] },
    { email: EMAIL, role: 'admin' },
    { email: EMAIL, ip: '192.0.2.99' },
    { email: EMAIL, code: '123456' },
  ])('rejects invalid request data %j', async (payload) => {
    const response = await submit(payload);

    expect(response.statusCode).toBe(400);

    expect(response.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request data',
      },
    });

    expect(requestCode).not.toHaveBeenCalled();
  });

  it('rejects requests without an Origin header', async () => {
    const response = await app.inject({
      method: 'POST',

      url: URL,

      payload: {
        email: EMAIL,
      },
    });

    expect(response.statusCode).toBe(403);

    expect(requestCode).not.toHaveBeenCalled();
  });

  it.each([
    'null',
    '*',
    'https://evil.test',
    'http://localhost:8081',
    'http://localhost:8080.evil.test',
    'https://localhost:8080',
  ])('rejects untrusted origin %s', async (origin) => {
    const response = await submit({ email: EMAIL }, origin);

    expect(response.statusCode).toBe(403);

    expect(response.json()).toEqual({
      error: {
        code: 'ORIGIN_NOT_ALLOWED',
        message: 'Request origin is not allowed',
      },
    });

    expect(requestCode).not.toHaveBeenCalled();
  });

  it('does not trust a spoofed forwarded IP', async () => {
    const response = await app.inject({
      method: 'POST',

      url: URL,

      remoteAddress: IP,

      headers: {
        origin: ORIGIN,

        'x-forwarded-for': '192.0.2.99',
      },

      payload: {
        email: EMAIL,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(requestCode).toHaveBeenCalledExactlyOnceWith(EMAIL, IP);
  });

  it('prevents caching of authentication responses', async () => {
    const response = await submit();

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('includes HTTP security headers', async () => {
    const response = await submit();

    expect(response.headers['x-content-type-options']).toBe('nosniff');

    expect(response.headers['content-security-policy']).toBeDefined();
  });

  it('does not create authentication cookies', async () => {
    const response = await submit();

    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('rejects oversized request bodies', async () => {
    const response = await submit({
      email: 'a'.repeat(5000),
    });

    expect(response.statusCode).toBe(413);

    expect(requestCode).not.toHaveBeenCalled();
  });

  it('rejects malformed JSON', async () => {
    const response = await app.inject({
      method: 'POST',

      url: URL,

      headers: {
        origin: ORIGIN,

        'content-type': 'application/json',
      },

      payload: '{"email":',
    });

    expect(response.statusCode).toBe(400);

    expect(requestCode).not.toHaveBeenCalled();
  });

  it('sanitizes unexpected infrastructure failures', async () => {
    requestCode.mockRejectedValueOnce(new Error('Synthetic database password and OTP'));

    const response = await submit();

    expect(response.statusCode).toBe(500);

    expect(response.json()).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected server error occurred',
      },
    });

    expect(response.body).not.toContain('Synthetic database password');
  });

  it('rejects unexpected service response fields', async () => {
    requestCode.mockResolvedValueOnce({
      ...GENERIC_RESPONSE,
      token: 'synthetic-secret',
    } as typeof GENERIC_RESPONSE);

    const response = await submit();

    expect(response.statusCode).toBe(500);

    expect(response.body).not.toContain('synthetic-secret');
  });

  it('enforces the HTTP route rate limit', async () => {
    for (let i = 0; i < 30; i++) {
      const response = await submit();

      expect(response.statusCode).toBe(200);
    }

    const blocked = await submit();

    expect(blocked.statusCode).toBe(429);

    expect(requestCode).toHaveBeenCalledTimes(30);
  });

  it.each(['/api/auth/verify-code', '/api/auth/totp', '/api/auth/logout'])(
    'does not expose unfinished endpoint %s',
    async (url) => {
      const response = await app.inject({
        method: 'POST',

        url,

        headers: {
          origin: ORIGIN,
        },

        payload: {},
      });

      expect(response.statusCode).toBe(404);
    },
  );

  it('does not expose an unfinished profile endpoint', async () => {
    const response = await app.inject({
      method: 'GET',

      url: '/api/auth/me',
    });

    expect(response.statusCode).toBe(404);
  });

  it('does not expose OTP issuance in the default application', async () => {
    const defaultApp = await buildApp(
      loadEnv({
        NODE_ENV: 'test',
      }),
    );

    try {
      const response = await defaultApp.inject({
        method: 'POST',

        url: URL,

        headers: {
          origin: ORIGIN,
        },

        payload: {
          email: EMAIL,
        },
      });

      expect(response.statusCode).toBe(404);
    } finally {
      await defaultApp.close();
    }
  });
});
