import type { FastifyInstance } from 'fastify';

import {
  KioskScanRequestSchema,
  KioskScanResponseSchema,
  type KioskScanRequest,
} from '@xie-library/shared';

import { AppError } from '../lib/errors.js';
import type { KioskScanService } from '../lib/kiosk/service.js';

interface KioskRoutesOptions {
  service: KioskScanService;
}

export async function kioskRoutes(
  app: FastifyInstance,
  options: KioskRoutesOptions,
): Promise<void> {
  app.post<{ Body: unknown }>(
    '/kiosk/scan',
    {
      config: {
        rateLimit: {
          max: 60,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      // Validate the incoming barcode request.
      const requestResult = KioskScanRequestSchema.safeParse(
        request.body,
      );

      if (!requestResult.success) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Invalid kiosk scan request',
        );
      }

      const scanRequest: KioskScanRequest = requestResult.data;

      // Process the scan through the injected service.
      const serviceResponse = await options.service.processScan(
        scanRequest,
      );

      // Validate the service response before sending it.
      const responseResult = KioskScanResponseSchema.safeParse(
        serviceResponse,
      );

      if (!responseResult.success) {
        request.log.error(
          { requestId: request.id },
          'Kiosk service returned an invalid response',
        );

        throw new AppError(
          500,
          'INVALID_KIOSK_RESPONSE',
          'The kiosk scan could not be processed',
        );
      }

      return reply.status(200).send(responseResult.data);
    },
  );
}
