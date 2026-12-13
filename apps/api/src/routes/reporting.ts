import type { FastifyInstance, FastifyPluginOptions } from 'fastify';

import { requireStaff } from '../middleware/authorization.js';

import type { VisitHistoryService } from '../reporting/services/visit-history.service.js';

import type { AnalyticsService } from '../reporting/services/analytics.service.js';

export interface ReportingRoutesOptions extends FastifyPluginOptions {
  visits: Pick<VisitHistoryService, 'list' | 'listForPerson'>;

  analytics: Pick<
    AnalyticsService,
    | 'summary'
    | 'daily'
    | 'department'
    | 'division'
    | 'hourly'
    | 'duration'
    | 'durationDistribution'
    | 'topVisitors'
  >;
}

export async function reportingRoutes(
  app: FastifyInstance,
  options: ReportingRoutesOptions,
): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('Pragma', 'no-cache');
  });

  const config = {
    staffAuthentication: true,
    rateLimit: {
      max: 60,
      timeWindow: '1 minute',
    },
  } as const;

  app.get('/visits', { config }, async (request, reply) => {
    requireStaff(request);

    return reply.status(200).send(await options.visits.list(request.query));
  });

  app.get('/people/:xieId/visits', { config }, async (request, reply) => {
    requireStaff(request);

    return reply
      .status(200)
      .send(await options.visits.listForPerson(request.params, request.query));
  });

  const analyticsRoutes = [
    ['summary', 'summary'],
    ['daily', 'daily'],
    ['department', 'department'],
    ['division', 'division'],
    ['hourly', 'hourly'],
    ['duration', 'duration'],
    ['duration-distribution', 'durationDistribution'],
    ['top-visitors', 'topVisitors'],
  ] as const;

  for (const [path, operation] of analyticsRoutes) {
    app.get(`/analytics/${path}`, { config }, async (request, reply) => {
      requireStaff(request);

      const response = await options.analytics[operation](request.query);

      return reply.status(200).send(response);
    });
  }
}
