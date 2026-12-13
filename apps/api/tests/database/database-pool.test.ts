import { describe, expect, it, vi } from 'vitest';

import { loadDatabaseEnv } from '../../src/config/database-env.js';

import {
  createDatabasePool,
  createPoolConfig,
  getDatabasePoolStats,
} from '../../src/lib/database/pool.js';

function testEnv(overrides: NodeJS.ProcessEnv = {}) {
  return loadDatabaseEnv({
    DATABASE_URL: 'postgresql://library_app:test%40password@postgres:5432/xie_library',
    ...overrides,
  });
}

describe('PostgreSQL connection pool', () => {
  it('uses the restricted application identity', () => {
    const config = createPoolConfig(testEnv());

    expect(config.user).toBe('library_app');

    expect(config.database).toBe('xie_library');

    expect(config.host).toBe('postgres');
    expect(config.port).toBe(5432);
  });

  it('decodes the database password', () => {
    expect(createPoolConfig(testEnv()).password).toBe('test@password');
  });

  it('uses explicit connection parameters', () => {
    expect(createPoolConfig(testEnv())).not.toHaveProperty('connectionString');
  });

  it('applies pool defaults', () => {
    expect(createPoolConfig(testEnv())).toMatchObject({
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
      statement_timeout: 15000,
      lock_timeout: 5000,
      idle_in_transaction_session_timeout: 10000,
      application_name: 'xie-library-api',
      keepAlive: true,
      allowExitOnIdle: false,
      ssl: false,
    });
  });

  it('applies custom pool settings', () => {
    const config = createPoolConfig(
      testEnv({
        DB_POOL_MAX: '5',
        DB_CONNECT_TIMEOUT_MS: '3000',
        DB_STATEMENT_TIMEOUT_MS: '20000',
      }),
    );

    expect(config.max).toBe(5);

    expect(config.connectionTimeoutMillis).toBe(3000);

    expect(config.statement_timeout).toBe(20000);
  });

  it('uses UTC and a controlled search path', () => {
    expect(createPoolConfig(testEnv()).options).toBe(
      '-c timezone=UTC -c search_path=pg_catalog,public',
    );
  });

  it('uses the default PostgreSQL port', () => {
    const config = createPoolConfig(
      testEnv({
        DATABASE_URL: 'postgresql://library_app:test@postgres/xie_library',
      }),
    );

    expect(config.port).toBe(5432);
  });

  it('supports IPv6 host addresses', () => {
    const config = createPoolConfig(
      testEnv({
        DATABASE_URL: 'postgresql://library_app:test@[::1]:5432/xie_library',
      }),
    );

    expect(config.host).toBe('::1');
  });

  it('creates a lazy connection pool', async () => {
    const pool = createDatabasePool(testEnv(), { error: vi.fn() });

    try {
      expect(getDatabasePoolStats(pool)).toEqual({
        total: 0,
        idle: 0,
        waiting: 0,
      });
    } finally {
      await pool.end();
    }
  });

  it('handles idle connection errors safely', async () => {
    const logger = {
      error: vi.fn(),
    };

    const pool = createDatabasePool(testEnv(), logger);

    try {
      pool.emit(
        'error',
        Object.assign(new Error('synthetic private detail'), { code: 'ECONNRESET' }),
      );

      expect(logger.error).toHaveBeenCalledWith(
        {
          code: 'DATABASE_UNAVAILABLE',
        },
        'Unexpected idle database connection error',
      );
    } finally {
      await pool.end();
    }
  });
});
