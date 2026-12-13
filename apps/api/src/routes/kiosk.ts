import type { FastifyInstance } from 'fastify';

import { KioskDeviceMeResponseSchema } from '@xie-library/shared';

import { requireKiosk } from '../middleware/authorization.js';

import { AppError } from '../lib/errors.js';

import {
  processAttendanceHttpRequest,
  type AttendanceHttpProcessor,
} from '../attendance/http-processing.js';

export interface KioskRouteOptions {
  attendanceProcessor?: AttendanceHttpProcessor;
}

export async function kioskRoutes(
  app: FastifyInstance,
  options: KioskRouteOptions = {},
): Promise<void> {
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

  app.post('/scan', { config: { kioskAuthentication: true } }, async (request, reply) => {
    requireKiosk(request);

    if (options.attendanceProcessor === undefined) {
      throw new AppError(
        503,
        'SERVICE_UNAVAILABLE',
        'Attendance processing is temporarily unavailable',
      );
    }

    const response = await processAttendanceHttpRequest(request, options.attendanceProcessor);

    return reply.status(200).send(response);
  });
}
