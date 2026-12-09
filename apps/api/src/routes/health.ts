import type { FastifyInstance } from 'fastify';

import { HealthResponseSchema, type HealthResponse } from '@xie-library/shared';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Reply: HealthResponse }>(
    '/health',
    {
      config: {
        rateLimit: {
          max: 60,
          timeWindow: '1 minute',
        },
      },
    },
    async (_request, reply) => {
      const response = HealthResponseSchema.parse({
        status: 'ok',
        service: 'xie-library-api',
        timestamp: new Date().toISOString(),
      });

      return reply.status(200).send(response);
    },
  );
}
