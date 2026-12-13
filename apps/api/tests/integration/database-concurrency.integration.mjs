import assert from 'node:assert/strict';

import { loadDatabaseEnv } from '../../dist/config/database-env.js';

import { createDatabase } from '../../dist/lib/database/database.js';

import { DatabaseError } from '../../dist/lib/database/errors.js';

if (process.env.DB_INTEGRATION_TEST !== 'schema-test' || process.env.NODE_ENV !== 'test') {
  throw new Error('Isolated integration environment required');
}

const env = loadDatabaseEnv({
  ...process.env,
  DB_POOL_MAX: '3',
  DB_CONNECT_TIMEOUT_MS: '2000',
  DB_STATEMENT_TIMEOUT_MS: '3000',
  DB_LOCK_TIMEOUT_MS: '500',
  DB_IDLE_TRANSACTION_TIMEOUT_MS: '15000',
  DB_APPLICATION_NAME: 'xie-concurrency-integration',
});

const url = new URL(env.DATABASE_URL);

if (
  url.hostname !== 'postgres' ||
  url.username !== 'library_app' ||
  url.pathname !== '/xie_library'
) {
  throw new Error('Unexpected integration database');
}

const logger = {
  error(details, message) {
    console.error({
      code: details.code,
      message,
    });
  },
};

const database = createDatabase(env, logger);

const LOCK_KEY = '781240001';

let passed = 0;

function deferred() {
  let resolve;

  const promise = new Promise((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

async function check(name, operation) {
  await operation();

  passed += 1;

  console.log(`PASS ${passed}: ${name}`);
}

async function expectError(operation, code) {
  await assert.rejects(operation, (error) => error instanceof DatabaseError && error.code === code);
}

async function withHeldTransactions(count, operation) {
  const release = deferred();

  const ready = Array.from({ length: count }, () => deferred());

  const workers = ready.map((signal) =>
    database.transaction(async (transaction) => {
      const result = await transaction.query('SELECT pg_backend_pid() AS pid');

      signal.resolve(result.rows[0].pid);

      await release.promise;
    }),
  );

  const completion = Promise.allSettled(workers);

  let timer;

  let operationFailed = false;

  let operationError;

  let workerResults;

  try {
    const pids = await Promise.race([
      Promise.all(ready.map((signal) => signal.promise)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Worker startup timed out')), 5000);
      }),
      Promise.race(workers).then(() => {
        throw new Error('Worker completed prematurely');
      }),
    ]);

    clearTimeout(timer);

    await operation(pids);
  } catch (error) {
    operationFailed = true;

    operationError = error;
  } finally {
    clearTimeout(timer);

    release.resolve();

    workerResults = await completion;
  }

  const workerErrors = workerResults
    .filter((result) => result.status === 'rejected')
    .map((result) => result.reason);

  if (operationFailed) {
    if (workerErrors.length > 0) {
      throw new AggregateError(
        [operationError, ...workerErrors],
        'Concurrency operation and worker cleanup failed',
      );
    }

    throw operationError;
  }

  if (workerErrors.length > 0) {
    throw new AggregateError(workerErrors, 'Concurrency worker cleanup failed');
  }
}

try {
  await database.initialize();

  await check('Actual PostgreSQL timeout settings', async () => {
    const result = await database.query(`
      SELECT
        current_setting('statement_timeout') AS statement_timeout,
        current_setting('lock_timeout') AS lock_timeout,
        current_setting(
          'idle_in_transaction_session_timeout'
        ) AS idle_transaction_timeout
    `);

    const row = result.rows[0];

    console.log('Session timeouts:', row);

    assert.equal(row.statement_timeout, '3s');

    assert.equal(row.lock_timeout, '500ms');

    assert.equal(row.idle_transaction_timeout, '15s');
  });

  await check('Concurrent queries return correct results', async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, index) =>
        database.query('SELECT $1::integer AS value', [index]),
      ),
    );

    assert.deepEqual(
      results.map((result) => result.rows[0].value),
      Array.from({ length: 30 }, (_, index) => index),
    );
  });

  await check('Concurrent transactions use separate connections', async () => {
    await withHeldTransactions(3, async (pids) => {
      assert.equal(new Set(pids).size, 3);

      const stats = database.getStats();

      assert.equal(stats.total, 3);
      assert.equal(stats.idle, 0);
    });
  });

  await check('Pool capacity is enforced', async () => {
    await withHeldTransactions(3, async () => {
      const stats = database.getStats();

      assert.equal(stats.total, 3);
      assert.equal(stats.idle, 0);
      assert.equal(stats.waiting, 0);
    });
  });

  await check('Advisory lock excludes competing transaction', async () => {
    await database.transaction(async (holder) => {
      await holder.query('SELECT pg_advisory_xact_lock($1::bigint)', [LOCK_KEY]);

      await database.transaction(async (competitor) => {
        const result = await competitor.query(
          `SELECT pg_try_advisory_xact_lock(
            $1::bigint
          ) AS acquired`,
          [LOCK_KEY],
        );

        assert.equal(result.rows[0].acquired, false);
      });
    });
  });

  await check('Advisory lock released after commit', async () => {
    await database.transaction(async (transaction) => {
      const result = await transaction.query(
        `SELECT pg_try_advisory_xact_lock(
          $1::bigint
        ) AS acquired`,
        [LOCK_KEY],
      );

      assert.equal(result.rows[0].acquired, true);
    });
  });

  await check('Advisory lock released after rollback', async () => {
    const failure = new Error('Synthetic rollback');

    await assert.rejects(
      () =>
        database.transaction(async (transaction) => {
          await transaction.query('SELECT pg_advisory_xact_lock($1::bigint)', [LOCK_KEY]);

          throw failure;
        }),
      (error) => error === failure,
    );

    await database.transaction(async (transaction) => {
      const result = await transaction.query(
        `SELECT pg_try_advisory_xact_lock(
          $1::bigint
        ) AS acquired`,
        [LOCK_KEY],
      );

      assert.equal(result.rows[0].acquired, true);
    });
  });

  await check('Competing lock request times out', async () => {
    await database.transaction(async (holder) => {
      await holder.query('SELECT pg_advisory_xact_lock($1::bigint)', [LOCK_KEY]);

      const started = performance.now();

      await expectError(
        () =>
          database.transaction(async (competitor) => {
            await competitor.query('SELECT pg_advisory_xact_lock($1::bigint)', [LOCK_KEY]);
          }),
        'DATABASE_TIMEOUT',
      );

      const elapsed = performance.now() - started;

      console.log(`Lock timeout elapsed: ${Math.round(elapsed)}ms`);

      assert.ok(elapsed >= 400);
      assert.ok(elapsed < 2800);
    });
  });

  await check('Connection recovers after lock timeout', async () => {
    const result = await database.query('SELECT 42 AS value');

    assert.equal(result.rows[0].value, 42);
  });

  await check('Serializable conflict is normalized', async () => {
    await expectError(
      () =>
        database.transaction(
          async (first) => {
            await first.query(`
              SELECT value
              FROM public.settings
              WHERE key = 'duplicate_window_entry_only'
            `);

            await database.transaction(
              async (second) => {
                await second.query(`
                  UPDATE public.settings
                  SET value = value
                  WHERE key = 'duplicate_window_entry_only'
                `);
              },
              { isolationLevel: 'serializable' },
            );

            await first.query(`
              UPDATE public.settings
              SET value = value
              WHERE key = 'duplicate_window_entry_only'
            `);
          },
          { isolationLevel: 'serializable' },
        ),
      'DATABASE_CONFLICT',
    );
  });

  await check('Pool exhaustion is bounded', async () => {
    await withHeldTransactions(3, async () => {
      const started = performance.now();

      const result = await database.query('SELECT 1').then(
        () => ({ succeeded: true }),
        (error) => ({
          succeeded: false,
          normalized: error instanceof DatabaseError,
          code: error instanceof DatabaseError ? error.code : 'UNNORMALIZED',
        }),
      );

      const elapsed = performance.now() - started;

      console.log('Pool exhaustion result:', {
        ...result,
        elapsedMs: Math.round(elapsed),
      });

      assert.equal(result.succeeded, false);
      assert.equal(result.normalized, true);
      assert.equal(result.code, 'DATABASE_TIMEOUT');

      assert.ok(elapsed >= 1500);
      assert.ok(elapsed < 6000);
    });
  });

  await check('Transaction acquisition timeout is normalized', async () => {
    await withHeldTransactions(3, async () => {
      let operationExecuted = false;

      const started = performance.now();

      await expectError(
        () =>
          database.transaction(async () => {
            operationExecuted = true;
          }),
        'DATABASE_TIMEOUT',
      );

      const elapsed = performance.now() - started;

      assert.equal(operationExecuted, false);

      assert.ok(elapsed >= 1500);
      assert.ok(elapsed < 6000);

      console.log(`Transaction acquisition timeout: ${Math.round(elapsed)}ms`);
    });
  });

  await check('Pool recovers after exhaustion', async () => {
    const result = await database.query('SELECT 42 AS value');

    assert.equal(result.rows[0].value, 42);
  });

  await check('All connections returned to pool', async () => {
    const stats = database.getStats();

    assert.ok(stats.total <= 3);
    assert.equal(stats.total, stats.idle);
    assert.equal(stats.waiting, 0);
  });
} finally {
  await database.close();
}

assert.equal(database.getState(), 'closed');

console.log(`\n${passed} LIVE CONCURRENCY CHECKS PASSED`);

console.log('CONCURRENCY CLEANUP COMPLETED');
