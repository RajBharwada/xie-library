import type { FastifyInstance, FastifyPluginOptions } from 'fastify';

import {
  RequestCodeRequestSchema,
  RequestCodeResponseSchema,
  type RequestCodeResponse,
} from '@xie-library/shared';

import type { OtpIssuanceService } from '../auth/services/otp-issuance.service.js';

import { AppError } from '../lib/errors.js';

import { requireTrustedOrigin } from '../middleware/request-origin.js';

import type { AuthenticationEndpointDependencies } from '../auth/http/authentication-dependencies.js';

import { registerAuthenticationEndpoints } from '../auth/http/authentication-endpoints.js';

export interface AuthRoutesOptions extends FastifyPluginOptions {
  endpoints?: AuthenticationEndpointDependencies;

  appOrigin: string;

  issuance: Pick<OtpIssuanceService, 'requestCode'>;
}

export async function authRoutes(app: FastifyInstance, options: AuthRoutesOptions): Promise<void> {
  const validateOrigin = requireTrustedOrigin(options.appOrigin);

  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('Pragma', 'no-cache');
  });

  if (options.endpoints !== undefined) {
    registerAuthenticationEndpoints(app, options.endpoints, options.appOrigin);
  }

  app.post<{
    Body: unknown;
    Reply: RequestCodeResponse;
  }>(
    '/request-code',
    {
      onRequest: validateOrigin,

      bodyLimit: 4096,

      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const result = RequestCodeRequestSchema.safeParse(request.body);

      if (!result.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request data');
      }

      const response = await options.issuance.requestCode(result.data.email, request.ip);

      return reply.status(200).send(RequestCodeResponseSchema.parse(response));
    },
  );
}
