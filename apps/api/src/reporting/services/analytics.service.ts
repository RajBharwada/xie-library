import {
  AnalyticsQuerySchema,
  AnalyticsSummaryExchangeSchema,
  DailyAnalyticsExchangeSchema,
  DepartmentAnalyticsExchangeSchema,
  DivisionAnalyticsExchangeSchema,
  HourlyAnalyticsExchangeSchema,
  DurationAnalyticsExchangeSchema,
  DurationDistributionExchangeSchema,
  TopVisitorsQuerySchema,
  TopVisitorsExchangeSchema,
} from '@xie-library/shared';

import { AppError } from '../../lib/errors.js';

import type {
  AnalyticsRepository,
  AnalyticsOperation,
} from '../repositories/postgres-analytics.repository.js';

export class AnalyticsService {
  constructor(private readonly repository: AnalyticsRepository) {}

  private parseQuery(input: unknown) {
    const parsed = AnalyticsQuerySchema.safeParse(input);

    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid analytics query');
    }

    return parsed.data;
  }

  private async exchange(operation: AnalyticsOperation, input: unknown) {
    const query = this.parseQuery(input);

    const response = await this.repository.read(operation, query);

    return { query, response };
  }

  async summary(input: unknown) {
    return AnalyticsSummaryExchangeSchema.parse(await this.exchange('summary', input)).response;
  }

  async daily(input: unknown) {
    return DailyAnalyticsExchangeSchema.parse(await this.exchange('daily', input)).response;
  }

  async department(input: unknown) {
    return DepartmentAnalyticsExchangeSchema.parse(await this.exchange('department', input))
      .response;
  }

  async division(input: unknown) {
    return DivisionAnalyticsExchangeSchema.parse(await this.exchange('division', input)).response;
  }

  async hourly(input: unknown) {
    return HourlyAnalyticsExchangeSchema.parse(await this.exchange('hourly', input)).response;
  }

  async duration(input: unknown) {
    return DurationAnalyticsExchangeSchema.parse(await this.exchange('duration', input)).response;
  }

  async durationDistribution(input: unknown) {
    return DurationDistributionExchangeSchema.parse(
      await this.exchange('duration-distribution', input),
    ).response;
  }

  async topVisitors(input: unknown) {
    const parsed = TopVisitorsQuerySchema.safeParse(input);

    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid top visitors query');
    }

    const query = parsed.data;

    const response = await this.repository.topVisitors(query);

    return TopVisitorsExchangeSchema.parse({
      query,
      response,
    }).response;
  }
}
