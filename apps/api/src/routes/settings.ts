import type { FastifyInstance, FastifyPluginOptions } from 'fastify';

import {
  KioskSettingsSchema,
  SettingsResponseSchema,
  type LibrarySettings,
} from '@xie-library/shared';

import { requireKiosk, requireRole } from '../middleware/authorization.js';

export interface SettingsRoutesOptions extends FastifyPluginOptions {
  settings: {
    read(): Promise<LibrarySettings>;
  };
}

export async function settingsRoutes(
  app: FastifyInstance,
  options: SettingsRoutesOptions,
): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('Pragma', 'no-cache');
  });

  app.get(
    '/admin/settings',
    {
      config: {
        staffAuthentication: true,
        rateLimit: {
          max: 60,
          timeWindow: '1 minute',
        },
      },
      preHandler: requireRole('admin'),
    },
    async (_request, reply) => {
      const settings = SettingsResponseSchema.parse(await options.settings.read());

      return reply.status(200).send(settings);
    },
  );

  app.get(
    '/kiosk/settings',
    {
      config: {
        kioskAuthentication: true,
        rateLimit: {
          max: 60,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      requireKiosk(request);

      const settings = KioskSettingsSchema.parse(await options.settings.read());

      return reply.status(200).send(settings);
    },
  );
}
