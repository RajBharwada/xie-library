import pg from 'pg';

import type { Pool, PoolConfig } from 'pg';

import type { DatabaseEnv } from '../../config/database-env.js';

import { normalizeDatabaseError } from './errors.js';

export interface DatabasePoolLogger {
  error(
    details: {
      code: string;
    },
    message: string,
  ): void;
}

export function createPoolConfig(env: DatabaseEnv): PoolConfig {
  const url = new URL(env.DATABASE_URL);

  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),

    port: url.port === '' ? 5432 : Number(url.port),

    database: 'xie_library',

    user: 'library_app',

    password: decodeURIComponent(url.password),

    max: env.DB_POOL_MAX,

    idleTimeoutMillis: env.DB_POOL_IDLE_TIMEOUT_MS,

    connectionTimeoutMillis: env.DB_CONNECT_TIMEOUT_MS,

    statement_timeout: env.DB_STATEMENT_TIMEOUT_MS,

    lock_timeout: env.DB_LOCK_TIMEOUT_MS,

    idle_in_transaction_session_timeout: env.DB_IDLE_TRANSACTION_TIMEOUT_MS,

    application_name: env.DB_APPLICATION_NAME,

    options: '-c timezone=UTC -c search_path=pg_catalog,public',

    keepAlive: true,

    allowExitOnIdle: false,

    ssl: false,
  };
}

export function createDatabasePool(env: DatabaseEnv, logger: DatabasePoolLogger): Pool {
  const pool = new pg.Pool(createPoolConfig(env));

  pool.on('error', (error) => {
    const normalized = normalizeDatabaseError(error);

    logger.error(
      {
        code: normalized.code,
      },
      'Unexpected idle database connection error',
    );
  });

  return pool;
}

export interface DatabasePoolStats {
  total: number;
  idle: number;
  waiting: number;
}

export function getDatabasePoolStats(pool: Pool): DatabasePoolStats {
  return {
    total: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
  };
}
