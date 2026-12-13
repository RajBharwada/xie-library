import { createQueryConfig } from './query.js';

import type { Pool, QueryResult, QueryResultRow } from 'pg';

import type { DatabaseEnv } from '../../config/database-env.js';

import { DatabaseError, normalizeDatabaseError } from './errors.js';

import { createDatabasePool, getDatabasePoolStats } from './pool.js';

import type { DatabasePoolLogger, DatabasePoolStats } from './pool.js';

import { acquireVerifiedConnection } from './connection.js';

import { runTransaction } from './transaction.js';

import type { DatabaseQueryable, TransactionOperation, TransactionOptions } from './query.js';

export type DatabaseState = 'created' | 'initializing' | 'ready' | 'failed' | 'closing' | 'closed';

export class Database implements DatabaseQueryable {
  private state: DatabaseState = 'created';

  private initialization: Promise<void> | undefined;

  private shutdown: Promise<void> | undefined;

  private activeOperations = 0;

  private resolveDrain: (() => void) | undefined;

  constructor(private readonly pool: Pool) {}

  getState(): DatabaseState {
    return this.state;
  }

  getStats(): DatabasePoolStats {
    return getDatabasePoolStats(this.pool);
  }

  initialize(): Promise<void> {
    if (this.state === 'ready') {
      return Promise.resolve();
    }

    if (this.state === 'closing' || this.state === 'closed') {
      return Promise.reject(new DatabaseError('DATABASE_CLOSED'));
    }

    if (this.initialization) {
      return this.initialization;
    }

    this.state = 'initializing';

    this.initialization = this.initializeInternal();

    return this.initialization;
  }

  private async initializeInternal(): Promise<void> {
    try {
      const lease = await acquireVerifiedConnection(this.pool);

      try {
        lease.connection.assertHealthy();
      } finally {
        lease.release();
      }

      lease.connection.assertHealthy();

      if (this.state === 'initializing') {
        this.state = 'ready';
      }
    } catch (error) {
      if (this.state === 'initializing') {
        this.state = 'failed';
      }

      throw normalizeDatabaseError(error);
    }
  }

  private assertReady(): void {
    if (this.state === 'closing' || this.state === 'closed') {
      throw new DatabaseError('DATABASE_CLOSED');
    }

    if (this.state !== 'ready') {
      throw new DatabaseError('DATABASE_UNAVAILABLE');
    }
  }

  private beginOperation(): void {
    this.assertReady();

    this.activeOperations += 1;
  }

  private finishOperation(): void {
    this.activeOperations -= 1;

    if (this.activeOperations === 0) {
      const resolve = this.resolveDrain;

      this.resolveDrain = undefined;

      resolve?.();
    }
  }

  private waitForOperations(): Promise<void> {
    if (this.activeOperations === 0) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      this.resolveDrain = resolve;
    });
  }

  async query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<QueryResult<Row>> {
    this.beginOperation();

    try {
      const lease = await acquireVerifiedConnection(this.pool);

      let discard = false;

      try {
        lease.connection.assertHealthy();

        const result = await lease.client.query<Row>(createQueryConfig(text, values));

        lease.connection.assertHealthy();

        return result;
      } catch (error) {
        discard = true;

        throw lease.connection.error ?? normalizeDatabaseError(error);
      } finally {
        lease.release(discard);
      }
    } catch (error) {
      throw normalizeDatabaseError(error);
    } finally {
      this.finishOperation();
    }
  }

  async transaction<T>(
    operation: TransactionOperation<T>,
    options: TransactionOptions = {},
  ): Promise<T> {
    this.beginOperation();

    try {
      return await runTransaction(this.pool, operation, options);
    } finally {
      this.finishOperation();
    }
  }

  close(): Promise<void> {
    if (this.shutdown) {
      return this.shutdown;
    }

    this.state = 'closing';

    this.shutdown = this.closeInternal();

    return this.shutdown;
  }

  private async closeInternal(): Promise<void> {
    try {
      if (this.initialization) {
        await this.initialization.catch(() => undefined);
      }

      await this.waitForOperations();

      await this.pool.end();

      this.state = 'closed';
    } catch (error) {
      this.state = 'failed';

      throw normalizeDatabaseError(error);
    }
  }
}

export function createDatabase(env: DatabaseEnv, logger: DatabasePoolLogger): Database {
  return new Database(createDatabasePool(env, logger));
}
