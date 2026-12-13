import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { loadDatabaseEnv } from '../../dist/config/database-env.js';
import { createDatabase } from '../../dist/lib/database/database.js';
import { DatabaseError } from '../../dist/lib/database/errors.js';

if (process.env.DB_INTEGRATION_TEST !== 'schema-test' || process.env.NODE_ENV !== 'test') {
  throw new Error('Isolated integration environment required');
}

const env = loadDatabaseEnv({
  ...process.env,
  DB_POOL_MAX: '2',
  DB_CONNECT_TIMEOUT_MS: '2000',
  DB_STATEMENT_TIMEOUT_MS: '5000',
  DB_LOCK_TIMEOUT_MS: '500',
  DB_IDLE_TRANSACTION_TIMEOUT_MS: '10000',
  DB_APPLICATION_NAME: 'xie-outage-integration',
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

let passed = 0;

async function check(name, operation) {
  await operation();
  passed += 1;
  console.log(`PASS ${passed}: ${name}`);
}

async function waitFor(operation, timeoutMs = 90000) {
  const deadline = performance.now() + timeoutMs;

  while (performance.now() < deadline) {
    if (await operation()) {
      return;
    }

    await delay(250);
  }

  throw new Error('Outage coordination timed out');
}

async function probe() {
  try {
    const result = await database.query('SELECT 42 AS value');

    assert.equal(result.rows[0].value, 42);

    return {
      available: true,
    };
  } catch (error) {
    assert.ok(error instanceof DatabaseError);
    assert.equal(error.message, error.code);
    assert.equal(error.retryable, false);

    return {
      available: false,
      code: error.code,
    };
  }
}

function assertUnavailable(result) {
  assert.equal(result.available, false);

  assert.ok(
    ['DATABASE_UNAVAILABLE', 'DATABASE_TIMEOUT'].includes(result.code),
    `Unexpected outage classification: ${result.code}`,
  );
}

async function verifySettings() {
  const result = await database.query(`
    SELECT key, value
    FROM public.settings
    ORDER BY key
  `);

  assert.deepEqual(result.rows, [
    { key: 'close_time', value: '16:30' },
    { key: 'duplicate_window_entry_exit', value: 60 },
    { key: 'duplicate_window_entry_only', value: 600 },
    { key: 'scan_mode', value: 'entry_only' },
  ]);
}

try {
  await check('Runtime initializes before outage', async () => {
    await database.initialize();

    assert.equal(database.getState(), 'ready');
    assert.equal((await probe()).available, true);
  });

  await check('Original database settings verified', async () => {
    await verifySettings();
  });

  console.log('OUTAGE_READY');

  await check('Complete database outage detected', async () => {
    await waitFor(async () => {
      const result = await probe();

      if (result.available) {
        return false;
      }

      assertUnavailable(result);

      console.log('Outage classification:', result.code);

      return true;
    });
  });

  await check('Queries fail safely during outage', async () => {
    for (let index = 0; index < 3; index += 1) {
      const started = performance.now();

      const result = await probe();

      assertUnavailable(result);

      assert.ok(performance.now() - started < 8000);
    }
  });

  await check('Transactions cannot begin during outage', async () => {
    let callbackExecuted = false;

    await assert.rejects(
      database.transaction(async () => {
        callbackExecuted = true;
      }),
      (error) =>
        error instanceof DatabaseError &&
        error.message === error.code &&
        ['DATABASE_UNAVAILABLE', 'DATABASE_TIMEOUT'].includes(error.code),
    );

    assert.equal(callbackExecuted, false);
  });

  await check('Lifecycle remains initialized during outage', async () => {
    assert.equal(database.getState(), 'ready');
  });

  console.log('OUTAGE_CONFIRMED');

  await check('Existing runtime recovers after restart', async () => {
    await waitFor(async () => {
      const result = await probe();

      if (!result.available) {
        assertUnavailable(result);
      }

      return result.available;
    });

    assert.equal(database.getState(), 'ready');
  });

  await check('Database settings survive restart', async () => {
    await verifySettings();
  });

  await check('Transactions work after restart', async () => {
    const value = await database.transaction(
      async (transaction) => {
        const result = await transaction.query('SELECT $1::integer AS value', [123]);

        return result.rows[0].value;
      },
      { readOnly: true },
    );

    assert.equal(value, 123);
  });

  await check('Concurrent queries work after restart', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        database.query('SELECT $1::integer AS value', [index]),
      ),
    );

    assert.deepEqual(
      results.map((result) => result.rows[0].value),
      Array.from({ length: 10 }, (_, index) => index),
    );
  });

  await check('Pool integrity after recovery', async () => {
    const stats = database.getStats();

    assert.equal(stats.waiting, 0);
    assert.equal(stats.total, stats.idle);
    assert.ok(stats.total <= 2);
  });
} finally {
  await database.close();
}

assert.equal(database.getState(), 'closed');

console.log(`\n${passed} LIVE OUTAGE CHECKS PASSED`);
console.log('OUTAGE_TEST_COMPLETED');
