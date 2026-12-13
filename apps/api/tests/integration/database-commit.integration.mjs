import assert from 'node:assert/strict';
import pg from 'pg';

import { loadDatabaseEnv } from '../../dist/config/database-env.js';
import { createPoolConfig } from '../../dist/lib/database/pool.js';
import { runTransaction } from '../../dist/lib/database/transaction.js';
import { DatabaseError } from '../../dist/lib/database/errors.js';

if (process.env.DB_INTEGRATION_TEST !== 'schema-test' || process.env.NODE_ENV !== 'test') {
  throw new Error('Isolated integration environment required');
}

const env = loadDatabaseEnv({
  ...process.env,
  DB_POOL_MAX: '3',
  DB_CONNECT_TIMEOUT_MS: '2000',
  DB_STATEMENT_TIMEOUT_MS: '5000',
  DB_LOCK_TIMEOUT_MS: '500',
  DB_IDLE_TRANSACTION_TIMEOUT_MS: '10000',
  DB_APPLICATION_NAME: 'xie-commit-integration',
});

const url = new URL(env.DATABASE_URL);

assert.equal(url.hostname, 'postgres');
assert.equal(url.username, 'library_app');
assert.equal(url.pathname, '/xie_library');

const pool = new pg.Pool(createPoolConfig(env));

pool.on('error', () => {
  console.error('Unexpected idle connection failure');
});

const SETTING = 'duplicate_window_entry_only';

let passed = 0;
let originalValue;

async function check(name, operation) {
  await operation();
  passed += 1;
  console.log(`PASS ${passed}: ${name}`);
}

async function readSetting() {
  const result = await pool.query('SELECT value FROM public.settings WHERE key = $1', [SETTING]);

  assert.equal(result.rowCount, 1);

  return result.rows[0].value;
}

async function restoreSetting() {
  await pool.query('UPDATE public.settings SET value = $1::jsonb WHERE key = $2', [
    JSON.stringify(originalValue),
    SETTING,
  ]);
}

function createFaultPool(mode) {
  const metrics = {
    acquisitions: 0,
    commitAttempts: 0,
    successfulCommits: 0,
    releases: [],
  };

  const faultPool = {
    async connect() {
      metrics.acquisitions += 1;

      const client = await pool.connect();

      return {
        on(event, listener) {
          client.on(event, listener);
          return this;
        },

        removeListener(event, listener) {
          client.removeListener(event, listener);
          return this;
        },

        async query(...args) {
          if (args[0] !== 'COMMIT') {
            return client.query(...args);
          }

          metrics.commitAttempts += 1;

          if (mode === 'after-commit') {
            const result = await client.query(...args);

            assert.equal(result.command, 'COMMIT');

            metrics.successfulCommits += 1;
          }

          throw Object.assign(new Error('Synthetic commit acknowledgement failure'), {
            code: 'ECONNRESET',
          });
        },

        release(discard) {
          metrics.releases.push(discard);
          client.release(discard);
        },
      };
    },
  };

  return { faultPool, metrics };
}

async function executeFault(mode, value) {
  const { faultPool, metrics } = createFaultPool(mode);

  let callbackExecutions = 0;

  await assert.rejects(
    runTransaction(faultPool, async (transaction) => {
      callbackExecutions += 1;

      const result = await transaction.query(
        'UPDATE public.settings SET value = $1::jsonb WHERE key = $2',
        [JSON.stringify(value), SETTING],
      );

      assert.equal(result.rowCount, 1);

      return 'unconfirmed result';
    }),
    (error) => {
      assert.ok(error instanceof DatabaseError);

      assert.equal(error.code, 'DATABASE_COMMIT_UNKNOWN');

      assert.equal(error.message, 'DATABASE_COMMIT_UNKNOWN');

      assert.equal(error.retryable, false);

      return true;
    },
  );

  return { metrics, callbackExecutions };
}

try {
  originalValue = await readSetting();

  await check('Original setting verified', async () => {
    assert.equal(originalValue, 600);
  });

  let committedFault;

  await check('Lost acknowledgement returns unknown commit', async () => {
    committedFault = await executeFault('after-commit', 601);

    assert.equal(committedFault.metrics.successfulCommits, 1);
  });

  await check('Committed write remains persisted', async () => {
    assert.equal(await readSetting(), 601);
  });

  await check('Committed transaction is not retried', async () => {
    assert.equal(committedFault.callbackExecutions, 1);
    assert.equal(committedFault.metrics.acquisitions, 1);
    assert.equal(committedFault.metrics.commitAttempts, 1);
  });

  await check('Affected connection is discarded', async () => {
    assert.deepEqual(committedFault.metrics.releases, [true]);
  });

  await restoreSetting();

  let uncommittedFault;

  await check('Failure before commit returns unknown commit', async () => {
    uncommittedFault = await executeFault('before-commit', 602);

    assert.equal(uncommittedFault.metrics.successfulCommits, 0);
  });

  await check('Uncommitted write does not persist', async () => {
    assert.equal(await readSetting(), originalValue);
  });

  await check('Uncommitted transaction is not retried', async () => {
    assert.equal(uncommittedFault.callbackExecutions, 1);
    assert.equal(uncommittedFault.metrics.acquisitions, 1);
    assert.equal(uncommittedFault.metrics.commitAttempts, 1);
  });

  await check('Uncommitted connection is discarded', async () => {
    assert.deepEqual(uncommittedFault.metrics.releases, [true]);
  });

  await check('Normal transactions recover after both failures', async () => {
    const result = await runTransaction(
      pool,
      async (transaction) => {
        const response = await transaction.query('SELECT 42 AS value');

        return response.rows[0].value;
      },
      { readOnly: true },
    );

    assert.equal(result, 42);
  });

  await check('Original setting and pool integrity verified', async () => {
    assert.equal(await readSetting(), originalValue);

    assert.equal(pool.waitingCount, 0);

    assert.equal(pool.totalCount, pool.idleCount);
  });
} finally {
  try {
    if (originalValue === 600) {
      await restoreSetting();
    }
  } finally {
    await pool.end();
  }
}

console.log(`${passed} LIVE COMMIT FAULT CHECKS PASSED`);
console.log('COMMIT FAULT TEST CLEANUP COMPLETED');
