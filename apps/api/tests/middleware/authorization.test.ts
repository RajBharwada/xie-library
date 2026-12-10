import Fastify from 'fastify';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { FastifyInstance } from 'fastify';

import type { StaffRole } from '@xie-library/shared';

import type { AuthContext } from '../../src/auth/types/context.js';

import { registerAuthentication } from '../../src/middleware/authentication.js';

import { registerErrorHandler } from '../../src/middleware/error-handler.js';

import { requireRole, requireKiosk, requireKioskAuth } from '../../src/middleware/authorization.js';

function staffContext(role: StaffRole): AuthContext {
  return {
    kind: 'staff',
    staff: {
      id: '550e8400-e29b-41d4-a716-446655440000',
      xieId: 'TEST001',
      fullName: 'Synthetic Staff',
      email: 'staff@example.com',
      role,
    },
    sessionIdHash: 'a'.repeat(64),
  };
}

const identities: Record<string, AuthContext> = {
  anonymous: {
    kind: 'anonymous',
  },

  faculty: staffContext('faculty'),

  librarian: staffContext('librarian'),

  admin: staffContext('admin'),

  kiosk: {
    kind: 'kiosk',
    deviceId: 'test-kiosk',
    deviceName: 'Synthetic Kiosk',
  },
};

describe('Authorization middleware', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = Fastify({
      logger: false,
    });

    registerErrorHandler(app);

    await registerAuthentication(app);

    // Test-only identity injection.
    // Never include this hook in application code.
    app.addHook('onRequest', async (request) => {
      const identity = request.headers['x-test-identity'];

      if (typeof identity === 'string') {
        request.auth = identities[identity] ?? {
          kind: 'anonymous',
        };
      }
    });

    app.get('/public', async () => {
      return {
        status: 'ok',
      };
    });

    app.get(
      '/staff',
      {
        preHandler: requireRole('faculty', 'librarian', 'admin'),
      },
      async () => ({
        status: 'ok',
      }),
    );

    app.get(
      '/librarian',
      {
        preHandler: requireRole('librarian', 'admin'),
      },
      async () => ({
        status: 'ok',
      }),
    );

    app.get(
      '/admin',
      {
        preHandler: requireRole('admin'),
      },
      async () => ({
        status: 'ok',
      }),
    );

    app.get(
      '/kiosk',
      {
        preHandler: requireKioskAuth,
      },
      async (request) => ({
        deviceId: requireKiosk(request).deviceId,
      }),
    );

    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('allows anonymous public requests', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/public',
    });

    expect(response.statusCode).toBe(200);
  });

  it.each(['/staff', '/librarian', '/admin', '/kiosk'])(
    'rejects anonymous access to %s',
    async (url) => {
      const response = await app.inject({
        method: 'GET',
        url,
      });

      expect(response.statusCode).toBe(401);

      expect(response.json()).toMatchObject({
        error: {
          code: 'UNAUTHENTICATED',
        },
      });
    },
  );

  it.each(['faculty', 'librarian', 'admin'])('allows %s to access staff routes', async (role) => {
    const response = await app.inject({
      method: 'GET',
      url: '/staff',
      headers: {
        'x-test-identity': role,
      },
    });

    expect(response.statusCode).toBe(200);
  });

  it.each(['librarian', 'admin'])('allows %s to access librarian routes', async (role) => {
    const response = await app.inject({
      method: 'GET',
      url: '/librarian',
      headers: {
        'x-test-identity': role,
      },
    });

    expect(response.statusCode).toBe(200);
  });

  it('rejects faculty access to librarian routes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/librarian',
      headers: {
        'x-test-identity': 'faculty',
      },
    });

    expect(response.statusCode).toBe(403);
  });

  it('allows administrators to access admin routes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/admin',
      headers: {
        'x-test-identity': 'admin',
      },
    });

    expect(response.statusCode).toBe(200);
  });

  it.each(['faculty', 'librarian', 'kiosk'])(
    'rejects %s access to admin routes',
    async (identity) => {
      const response = await app.inject({
        method: 'GET',
        url: '/admin',
        headers: {
          'x-test-identity': identity,
        },
      });

      expect(response.statusCode).toBe(403);
    },
  );

  it.each(['faculty', 'librarian', 'admin'])(
    'rejects %s access to kiosk routes',
    async (identity) => {
      const response = await app.inject({
        method: 'GET',
        url: '/kiosk',
        headers: {
          'x-test-identity': identity,
        },
      });

      expect(response.statusCode).toBe(403);
    },
  );

  it('allows authenticated kiosk access', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/kiosk',
      headers: {
        'x-test-identity': 'kiosk',
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual({
      deviceId: 'test-kiosk',
    });
  });

  it.each(['/staff', '/librarian'])('rejects kiosk access to %s', async (url) => {
    const response = await app.inject({
      method: 'GET',
      url,
      headers: {
        'x-test-identity': 'kiosk',
      },
    });

    expect(response.statusCode).toBe(403);
  });

  it('does not leak identity between requests', async () => {
    const authenticated = await app.inject({
      method: 'GET',
      url: '/admin',
      headers: {
        'x-test-identity': 'admin',
      },
    });

    expect(authenticated.statusCode).toBe(200);

    const anonymous = await app.inject({
      method: 'GET',
      url: '/admin',
    });

    expect(anonymous.statusCode).toBe(401);
  });

  it('rejects an empty role configuration', () => {
    expect(() => requireRole()).toThrow('At least one allowed role must be specified');
  });
});
