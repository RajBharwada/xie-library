import type { Pool, PoolClient } from 'pg';

import type { DatabaseError } from './errors.js';
import { normalizeDatabaseError, normalizePoolError } from './errors.js';

import { verifyDatabaseIdentity } from './identity.js';

export class ConnectionFailureTracker {
  private failure: DatabaseError | undefined;

  readonly handleError = (error: unknown): void => {
    this.failure ??= normalizeDatabaseError(error);
  };

  get error(): DatabaseError | undefined {
    return this.failure;
  }

  assertHealthy(): void {
    if (this.failure) {
      throw this.failure;
    }
  }
}

export class VerifiedConnection {
  private released = false;

  constructor(
    readonly client: PoolClient,
    readonly connection: ConnectionFailureTracker,
  ) {}

  release(discard = false): void {
    if (this.released) {
      return;
    }

    this.released = true;

    try {
      this.client.release(discard || this.connection.error !== undefined);
    } finally {
      this.client.removeListener('error', this.connection.handleError);
    }
  }
}

export async function acquireVerifiedConnection(
  pool: Pick<Pool, 'connect'>,
): Promise<VerifiedConnection> {
  let client: PoolClient;

  try {
    client = await pool.connect();
  } catch (error) {
    throw normalizePoolError(error);
  }

  const connection = new ConnectionFailureTracker();

  client.on('error', connection.handleError);

  const lease = new VerifiedConnection(client, connection);

  try {
    connection.assertHealthy();

    await verifyDatabaseIdentity(client);

    connection.assertHealthy();

    return lease;
  } catch (error) {
    const failure = connection.error ?? normalizeDatabaseError(error);

    lease.release(true);

    throw failure;
  }
}
