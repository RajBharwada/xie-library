import type { FastifyInstance, FastifyPluginOptions } from 'fastify';

import type { PeopleSearchResponse, PersonProfileResponse } from '@xie-library/shared';

import { requireStaff } from '../middleware/authorization.js';

import type { PeopleDirectoryService } from '../people/services/people-directory.service.js';

export interface PeopleRoutesOptions extends FastifyPluginOptions {
  directory: Pick<PeopleDirectoryService, 'search' | 'getProfile'>;
}

export async function peopleRoutes(
  app: FastifyInstance,
  options: PeopleRoutesOptions,
): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('Pragma', 'no-cache');
  });

  app.get<{
    Querystring: unknown;
    Reply: PeopleSearchResponse;
  }>(
    '/search',
    {
      config: {
        staffAuthentication: true,
        rateLimit: {
          max: 60,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      requireStaff(request);

      const response = await options.directory.search(request.query);

      return reply.status(200).send(response);
    },
  );

  app.get<{
    Params: unknown;
    Reply: PersonProfileResponse;
  }>(
    '/:xieId',
    {
      config: {
        staffAuthentication: true,
        rateLimit: {
          max: 60,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      requireStaff(request);

      const response = await options.directory.getProfile(request.params);

      return reply.status(200).send(response);
    },
  );
}
