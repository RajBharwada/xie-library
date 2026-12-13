import type { FastifyInstance } from 'fastify';

import { KioskDeviceMeResponseSchema } from '@xie-library/shared';

import { requireKiosk } from '../middleware/authorization.js';

export async function kioskRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('Pragma', 'no-cache');
  });

  app.get('/me', { config: { kioskAuthentication: true } }, async (request) => {
    const auth = requireKiosk(request);

    return KioskDeviceMeResponseSchema.parse({
      device: {
        deviceId: auth.deviceId,
        deviceName: auth.deviceName,
      },
    });
  });
}
