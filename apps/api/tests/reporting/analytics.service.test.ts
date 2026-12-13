import { describe, expect, it, vi } from 'vitest';

import { DURATION_BUCKETS } from '@xie-library/shared';

import { AnalyticsService } from '../../src/reporting/services/analytics.service.js';

const query = {
  from: '2026-12-01',
  to: '2026-12-13',
};

const emptyDuration = {
  totalVisits: 0,
  entryOnlyVisits: 0,
  completedVisits: 0,
  openVisits: 0,
  autoClosedVisits: 0,
  averageDurationMinutes: null,
  minimumDurationMinutes: null,
  maximumDurationMinutes: null,
};

function setup(response: unknown = emptyDuration) {
  const repository = {
    read: vi.fn().mockResolvedValue(response),
    topVisitors: vi.fn().mockResolvedValue({
      visitors: [],
    }),
  };

  return {
    repository,
    service: new AnalyticsService(repository),
  };
}

describe('AnalyticsService', () => {
  it('rejects reversed reporting dates', async () => {
    const { service, repository } = setup();

    await expect(
      service.summary({
        from: '2026-12-13',
        to: '2026-12-01',
      }),
    ).rejects.toThrow('Invalid analytics query');

    expect(repository.read).not.toHaveBeenCalled();
  });

  it('rejects excessive reporting ranges', async () => {
    const { service, repository } = setup();

    await expect(
      service.daily({
        from: '2024-01-01',
        to: '2026-12-13',
      }),
    ).rejects.toThrow('Invalid analytics query');

    expect(repository.read).not.toHaveBeenCalled();
  });

  it('rejects academic year filters for faculty', async () => {
    const { service, repository } = setup();

    await expect(
      service.division({
        ...query,
        personType: 'faculty',
        year: 1,
      }),
    ).rejects.toThrow('Invalid analytics query');

    expect(repository.read).not.toHaveBeenCalled();
  });

  it('returns null duration statistics for empty populations', async () => {
    const { service } = setup();

    await expect(service.duration(query)).resolves.toEqual(emptyDuration);
  });

  it('preserves valid zero-duration completed visits', async () => {
    const response = {
      ...emptyDuration,
      totalVisits: 1,
      completedVisits: 1,
      averageDurationMinutes: 0,
      minimumDurationMinutes: 0,
      maximumDurationMinutes: 0,
    };

    const { service } = setup(response);

    await expect(service.duration(query)).resolves.toEqual(response);
  });

  it('rejects inconsistent duration classifications', async () => {
    const { service } = setup({
      ...emptyDuration,
      totalVisits: 5,
    });

    await expect(service.duration(query)).rejects.toThrow();
  });

  it('rejects duration statistics without completed visits', async () => {
    const { service } = setup({
      ...emptyDuration,
      averageDurationMinutes: 10,
    });

    await expect(service.duration(query)).rejects.toThrow();
  });

  it('accepts the complete empty duration distribution', async () => {
    const response = {
      ...emptyDuration,
      distribution: DURATION_BUCKETS.map((bucket) => ({
        bucket,
        visitCount: 0,
      })),
    };

    const { service } = setup(response);

    await expect(service.durationDistribution(query)).resolves.toEqual(response);
  });

  it('rejects incomplete duration distributions', async () => {
    const { service } = setup({
      ...emptyDuration,
      distribution: [],
    });

    await expect(service.durationDistribution(query)).rejects.toThrow();
  });

  it('applies the default top visitors limit', async () => {
    const { service, repository } = setup();

    await expect(service.topVisitors(query)).resolves.toEqual({
      visitors: [],
    });

    expect(repository.topVisitors).toHaveBeenCalledWith({
      ...query,
      limit: 10,
    });
  });

  it('rejects invalid top visitors limits', async () => {
    const { service, repository } = setup();

    await expect(
      service.topVisitors({
        ...query,
        limit: 101,
      }),
    ).rejects.toThrow('Invalid top visitors query');

    expect(repository.topVisitors).not.toHaveBeenCalled();
  });

  it('rejects malformed repository responses', async () => {
    const { service } = setup({
      unexpected: true,
    });

    await expect(service.summary(query)).rejects.toThrow();
  });

  it('normalizes query-string academic years', async () => {
    const { service, repository } = setup({
      divisions: [],
    });

    await expect(
      service.division({
        ...query,
        year: '2',
      }),
    ).resolves.toEqual({
      divisions: [],
    });

    expect(repository.read).toHaveBeenCalledWith('division', {
      ...query,
      year: 2,
    });
  });

  it('propagates repository failures', async () => {
    const { service, repository } = setup();

    repository.read.mockRejectedValueOnce(new Error('DATABASE_FAILURE'));

    await expect(service.summary(query)).rejects.toThrow('DATABASE_FAILURE');
  });
});
