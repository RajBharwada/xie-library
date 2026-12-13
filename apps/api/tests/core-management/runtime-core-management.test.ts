import { describe, expect, it, vi } from 'vitest';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

import { createCoreManagement } from '../../src/core-management/runtime-core-management.js';

function setup() {
  const query = vi.fn();

  const database = {
    query,
  } as unknown as DatabaseQueryable;

  return {
    database,
    query,
    security: {
      SESSION_SECRET: 'ab'.repeat(32),
    },
  };
}

describe('Core management runtime composition', () => {
  it('constructs the people directory', () => {
    const { database, security } = setup();

    const result = createCoreManagement(database, security);

    expect(result.peopleDirectory.search).toBeTypeOf('function');

    expect(result.peopleDirectory.getProfile).toBeTypeOf('function');
  });

  it('constructs global and person visit history', () => {
    const { database, security } = setup();

    const result = createCoreManagement(database, security);

    expect(result.reporting.visits.list).toBeTypeOf('function');

    expect(result.reporting.visits.listForPerson).toBeTypeOf('function');
  });

  it('constructs every analytics operation', () => {
    const { database, security } = setup();

    const { analytics } = createCoreManagement(database, security).reporting;

    for (const operation of [
      'summary',
      'daily',
      'department',
      'division',
      'hourly',
      'duration',
      'durationDistribution',
      'topVisitors',
    ] as const) {
      expect(analytics[operation]).toBeTypeOf('function');
    }
  });

  it('does not query PostgreSQL during construction', () => {
    const { database, security, query } = setup();

    createCoreManagement(database, security);

    expect(query).not.toHaveBeenCalled();
  });

  it('rejects invalid cursor signing configuration', () => {
    const { database } = setup();

    expect(() =>
      createCoreManagement(database, {
        SESSION_SECRET: 'invalid',
      }),
    ).toThrow();
  });

  it('does not query PostgreSQL for invalid people queries', async () => {
    const { database, security, query } = setup();

    const result = createCoreManagement(database, security);

    await expect(result.peopleDirectory.search({ q: '' })).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(query).not.toHaveBeenCalled();
  });

  it('does not query PostgreSQL for invalid reporting queries', async () => {
    const { database, security, query } = setup();

    const result = createCoreManagement(database, security);

    await expect(result.reporting.visits.list({})).rejects.toMatchObject({
      statusCode: 400,
    });

    await expect(result.reporting.analytics.summary({})).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(query).not.toHaveBeenCalled();
  });
});
