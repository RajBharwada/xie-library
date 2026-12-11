import Fastify from 'fastify';

import { describe, expect, it } from 'vitest';

import { registerAuthentication } from '../../src/middleware/authentication.js';

import { registerErrorHandler } from '../../src/middleware/error-handler.js';

import { requireRole } from '../../src/middleware/authorization.js';

describe('Authentication foundation', () => {
  it('initializes requests as anonymous', async () => {
    const app = Fastify();

    try {
      await registerAuthentication(app);

      app.get('/identity', async (request) => ({
        kind: request.auth.kind,
      }));

      const response = await app.inject({
        method: 'GET',
        url: '/identity',
      });

      expect(response.json()).toEqual({
        kind: 'anonymous',
      });
    } finally {
      await app.close();
    }
  });

  it('does not trust client-supplied identity headers', async () => {
    const app = Fastify();

    try {
      registerErrorHandler(app);

      await registerAuthentication(app);

      app.get(
        '/admin',
        {
          preHandler: requireRole('admin'),
        },
        async () => ({
          status: 'ok',
        }),
      );

      const response = await app.inject({
        method: 'GET',
        url: '/admin',
        headers: {
          'x-test-identity': 'admin',
          'x-role': 'admin',
          'x-user-id': 'fake-user',
        },
      });

      expect(response.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });
});
