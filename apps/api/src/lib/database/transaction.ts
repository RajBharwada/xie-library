import { createQueryConfig } from './query.js';
import { acquireVerifiedConnection } from './connection.js';
import type { ConnectionFailureTracker } from './connection.js';

import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

import { DatabaseError, getDatabaseErrorCode, normalizeDatabaseError } from './errors.js';

import type {
  DatabaseQueryable,
  TransactionIsolationLevel,
  TransactionOperation,
  TransactionOptions,
} from './query.js';

const ISOLATION_LEVELS: Record<TransactionIsolationLevel, string> = {
  'read committed': 'READ COMMITTED',
  'repeatable read': 'REPEATABLE READ',
  serializable: 'SERIALIZABLE',
};

function createBeginStatement(options: TransactionOptions): string {
  const isolationLevel = options.isolationLevel ?? 'read committed';

  if (!Object.hasOwn(ISOLATION_LEVELS, isolationLevel)) {
    throw new DatabaseError('DATABASE_TRANSACTION_FAILED');
  }

  if (options.readOnly !== undefined && typeof options.readOnly !== 'boolean') {
    throw new DatabaseError('DATABASE_TRANSACTION_FAILED');
  }

  const accessMode = options.readOnly ? 'READ ONLY' : 'READ WRITE';

  return `BEGIN ISOLATION LEVEL ` + `${ISOLATION_LEVELS[isolationLevel]} ` + accessMode;
}

class TransactionContext implements DatabaseQueryable {
  private active = true;

  private pending = 0;

  private failed = false;

  private connectionUnsafe = false;

  constructor(
    private readonly client: PoolClient,
    private readonly connection: ConnectionFailureTracker,
  ) {}

  get hasPendingQueries(): boolean {
    return this.pending > 0;
  }

  get hasFailed(): boolean {
    return this.failed;
  }

  get mustDiscardConnection(): boolean {
    return this.connectionUnsafe || this.connection.error !== undefined;
  }

  deactivate(): void {
    this.active = false;
  }

  async query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<QueryResult<Row>> {
    if (!this.active) {
      throw new DatabaseError('DATABASE_CLOSED');
    }

    this.connection.assertHealthy();

    if (this.failed) {
      throw new DatabaseError('DATABASE_TRANSACTION_FAILED');
    }

    this.pending += 1;

    try {
      const result = await this.client.query<Row>(createQueryConfig(text, values));

      this.connection.assertHealthy();

      return result;
    } catch (error) {
      this.failed = true;

      const normalized = this.connection.error ?? normalizeDatabaseError(error);

      const code = getDatabaseErrorCode(error);

      if (
        normalized.code === 'DATABASE_UNAVAILABLE' ||
        normalized.code === 'DATABASE_ERROR' ||
        code === '25P03' ||
        code === '57P05' ||
        this.connection.error !== undefined
      ) {
        this.connectionUnsafe = true;
      }

      throw normalized;
    } finally {
      this.pending -= 1;
    }
  }
}

export async function runTransaction<T>(
  pool: Pick<Pool, 'connect'>,
  operation: TransactionOperation<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const beginStatement = createBeginStatement(options);

  const lease = await acquireVerifiedConnection(pool);

  const { client, connection } = lease;

  let discardConnection = false;

  let context: TransactionContext | undefined;

  try {
    try {
      connection.assertHealthy();

      const result = await client.query(beginStatement);

      connection.assertHealthy();

      if (result.command !== 'BEGIN') {
        throw new DatabaseError('DATABASE_TRANSACTION_FAILED');
      }
    } catch (error) {
      discardConnection = true;

      throw connection.error ?? normalizeDatabaseError(error);
    }

    context = new TransactionContext(client, connection);

    let result: T;

    try {
      result = await operation(context);

      context.deactivate();

      connection.assertHealthy();

      if (context.hasPendingQueries || context.hasFailed) {
        throw new DatabaseError('DATABASE_TRANSACTION_FAILED');
      }
    } catch (error) {
      context.deactivate();

      if (context.hasPendingQueries || context.mustDiscardConnection) {
        discardConnection = true;
      } else {
        try {
          const rollback = await client.query('ROLLBACK');

          if (rollback.command !== 'ROLLBACK' || connection.error !== undefined) {
            discardConnection = true;
          }
        } catch {
          discardConnection = true;
        }
      }

      throw error;
    }

    try {
      const commit = await client.query('COMMIT');

      if (commit.command === 'ROLLBACK') {
        throw new DatabaseError('DATABASE_TRANSACTION_FAILED');
      }

      if (commit.command !== 'COMMIT') {
        throw new DatabaseError('DATABASE_COMMIT_UNKNOWN');
      }
    } catch (error) {
      discardConnection = true;

      const normalized = normalizeDatabaseError(error);

      if (
        normalized.code === 'DATABASE_TRANSACTION_FAILED' ||
        normalized.code === 'DATABASE_CONFLICT' ||
        normalized.code === 'DATABASE_CONSTRAINT_VIOLATION'
      ) {
        throw normalized;
      }

      throw new DatabaseError('DATABASE_COMMIT_UNKNOWN');
    }

    return result;
  } finally {
    context?.deactivate();

    discardConnection ||= connection.error !== undefined;

    lease.release(discardConnection);
  }
}
