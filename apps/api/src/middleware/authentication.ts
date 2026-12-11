import type { FastifyInstance } from 'fastify';

import type { AuthContext } from '../auth/types/context.js';

export async function registerAuthentication(app: FastifyInstance): Promise<void> {
  app.decorateRequest('auth');

  app.addHook('onRequest', async (request) => {
    const context: AuthContext = {
      kind: 'anonymous',
    };

    request.auth = context;
  });
}
