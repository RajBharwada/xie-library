import type { FastifyInstance } from 'fastify';

import type { AuthContext } from '../auth/types/context.js';

import type { KioskDeviceRepository } from '../auth/repositories/kiosk.repository.js';

import { authenticateKiosk } from '../auth/services/kiosk-authentication.service.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    kioskAuthentication?: boolean;
  }
}

export interface AuthenticationDependencies {
  kioskDevices?: KioskDeviceRepository;
}

export async function registerAuthentication(
  app: FastifyInstance,
  dependencies: AuthenticationDependencies = {},
  scope: 'global' | 'route' = 'global',
): Promise<void> {
  app.decorateRequest('auth');

  app.addHook('onRequest', async (request) => {
    const context: AuthContext = {
      kind: 'anonymous',
    };

    request.auth = context;

    if (scope === 'route' && request.routeOptions.config.kioskAuthentication !== true) {
      return;
    }

    if (!dependencies.kioskDevices) {
      return;
    }

    if (request.headers.authorization === undefined) {
      return;
    }

    const authorizationHeaders = request.raw.rawHeaders.filter(
      (value, index) => index % 2 === 0 && value.toLowerCase() === 'authorization',
    );

    if (authorizationHeaders.length !== 1) {
      return;
    }

    const authenticated = await authenticateKiosk(
      dependencies.kioskDevices,
      request.headers.authorization,
    );

    if (authenticated !== null) {
      request.auth = authenticated;
    }
  });
}
