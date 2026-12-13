import Fastify from 'fastify';

import type { FastifyInstance } from 'fastify';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerSecurity } from '../../src/middleware/security.js';

import { registerAuthentication } from '../../src/middleware/authentication.js';

import { registerErrorHandler } from '../../src/middleware/error-handler.js';

import { generateToken, hashToken } from '../../src/auth/crypto/tokens.js';

import { STAFF_SESSION_COOKIE } from '../../src/auth/http/cookies.js';

import type { StaffAuthenticationService } from '../../src/auth/services/staff-authentication.service.js';

describe('Route-scoped staff authentication', () => {
  let app: FastifyInstance;

  const token = generateToken();

  const staff = {
    id: '12345678-1234-4234-8234-123456789abc',
    xieId: 'TEST-STAFF-001',
    fullName: 'Test Staff',
    email: 'staff@xavier.ac.in',
    role: 'faculty' as const,
  };

  const authenticate = vi.fn<StaffAuthenticationService['authenticate']>();

  beforeEach(async () => {
    authenticate.mockReset();

    authenticate.mockResolvedValue({
      staff,
      sessionIdHash: hashToken(token),
    });

    app = Fastify({ logger: false });

    registerErrorHandler(app);

    await registerSecurity(app);

    await registerAuthentication(
      app,
      {
        staffAuthentication: {
          authenticate,
        },
      },
      'route',
    );

    app.get('/public', async (request) => ({
      kind: request.auth.kind,
    }));

    app.get(
      '/staff',
      {
        config: {
          staffAuthentication: true,
        },
      },
      async (request) => ({
        kind: request.auth.kind,
      }),
    );

    app.get(
      '/kiosk',
      {
        config: {
          kioskAuthentication: true,
        },
      },
      async (request) => ({
        kind: request.auth.kind,
      }),
    );

    app.get(
      '/conflict',
      {
        config: {
          staffAuthentication: true,
          kioskAuthentication: true,
        },
      },
      async () => ({ success: true }),
    );

    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  function cookie() {
    return `${STAFF_SESSION_COOKIE}=${token}`;
  }

  it('authenticates staff on explicitly enabled routes', async () => {
    const response = await app.inject({
      url: '/staff',
      headers: {
        cookie: cookie(),
      },
    });

    expect(response.json()).toEqual({ kind: 'staff' });

    expect(authenticate).toHaveBeenCalledExactlyOnceWith(token);
  });

  it('does not authenticate staff on public routes', async () => {
    const response = await app.inject({
      url: '/public',
      headers: {
        cookie: cookie(),
      },
    });

    expect(response.json()).toEqual({ kind: 'anonymous' });

    expect(authenticate).not.toHaveBeenCalled();
  });

  it('does not authenticate staff cookies on kiosk routes', async () => {
    const response = await app.inject({
      url: '/kiosk',
      headers: {
        cookie: cookie(),
      },
    });

    expect(response.json()).toEqual({ kind: 'anonymous' });

    expect(authenticate).not.toHaveBeenCalled();
  });

  it('does not interpret a Bearer token as a staff session', async () => {
    const response = await app.inject({
      url: '/staff',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.json()).toEqual({ kind: 'anonymous' });

    expect(authenticate).not.toHaveBeenCalled();
  });

  it('rejects ambiguous session cookies before database access', async () => {
    const response = await app.inject({
      url: '/staff',
      headers: {
        cookie: `${cookie()}; ${cookie()}`,
      },
    });

    expect(response.json()).toEqual({ kind: 'anonymous' });

    expect(authenticate).not.toHaveBeenCalled();
  });

  it('keeps rejected sessions anonymous', async () => {
    authenticate.mockResolvedValueOnce(null);

    const response = await app.inject({
      url: '/staff',
      headers: {
        cookie: cookie(),
      },
    });

    expect(response.json()).toEqual({ kind: 'anonymous' });
  });

  it('fails closed when authentication persistence fails', async () => {
    authenticate.mockRejectedValueOnce(new Error('PRIVATE_DATABASE_FAILURE'));

    const response = await app.inject({
      url: '/staff',
      headers: {
        cookie: cookie(),
      },
    });

    expect(response.statusCode).toBeGreaterThanOrEqual(500);

    expect(response.body).not.toContain('PRIVATE_DATABASE_FAILURE');

    expect(response.body).not.toContain(token);
  });

  it('rejects conflicting staff and kiosk route configuration', async () => {
    const response = await app.inject({
      url: '/conflict',
      headers: {
        cookie: cookie(),
      },
    });

    expect(response.statusCode).toBeGreaterThanOrEqual(500);

    expect(authenticate).not.toHaveBeenCalled();
  });
});
