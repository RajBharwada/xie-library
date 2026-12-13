import assert from 'node:assert/strict';

import { setTimeout as delay } from 'node:timers/promises';

import { loadDatabaseEnv } from '../../dist/config/database-env.js';

import { createDatabase } from '../../dist/lib/database/database.js';

import { DatabaseError } from '../../dist/lib/database/errors.js';

if (process.env.DB_INTEGRATION_TEST !== 'schema-test' || process.env.NODE_ENV !== 'test') {
  throw new Error('Isolated integration environment required');
}

const databaseUrl = new URL(process.env.DATABASE_URL);

assert.equal(databaseUrl.hostname, 'postgres');
assert.equal(databaseUrl.username, 'library_app');
assert.equal(databaseUrl.pathname, '/xie_library');

const env = loadDatabaseEnv({
  ...process.env,
  DB_POOL_MAX: '1',
  DB_CONNECT_TIMEOUT_MS: '5000',
  DB_STATEMENT_TIMEOUT_MS: '3000',
  DB_LOCK_TIMEOUT_MS: '500',
  DB_IDLE_TRANSACTION_TIMEOUT_MS: '10000',
  DB_APPLICATION_NAME: 'xie-shutdown-integration',
});

const logger = {
  error: (details, message) => {
    console.error({
      code: details?.code,
      message,
    });
  },
};

let passed = 0;

const databases = [];

async function createReadyDatabase() {
  const database = createDatabase(env, logger);

  databases.push(database);

  await database.initialize();

  return database;
}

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

async function waitUntil(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;

  while (!predicate()) {
    if (Date.now() >= deadline) {
      throw new Error('Expected runtime condition was not reached');
    }

    await delay(10);
  }
}

function assertClosed(database) {
  assert.equal(database.getState(), 'closed');

  assert.deepEqual(database.getStats(), {
    total: 0,
    idle: 0,
    waiting: 0,
  });
}

function isClosedError(error) {
  return error instanceof DatabaseError && error.code === 'DATABASE_CLOSED';
}

try {
  await check('Active standalone query drains before shutdown', async () => {
    const database = await createReadyDatabase();

    const query = database.query('SELECT pg_sleep(0.25), 42::integer AS value');

    const shutdown = database.close();

    assert.equal(database.getState(), 'closing');

    const result = await query;

    assert.equal(result.rows[0].value, 42);

    await shutdown;

    assertClosed(database);
  });

  await check('Active transaction drains before shutdown', async () => {
    const database = await createReadyDatabase();

    const entered = deferred();
    const release = deferred();

    const transaction = database.transaction(async (tx) => {
      entered.resolve();

      await release.promise;

      const result = await tx.query('SELECT 73::integer AS value');

      return result.rows[0].value;
    });

    try {
      await entered.promise;

      const shutdown = database.close();

      assert.equal(database.getState(), 'closing');

      release.resolve();

      assert.equal(await transaction, 73);

      await shutdown;

      assertClosed(database);
    } finally {
      release.resolve();

      await Promise.allSettled([transaction]);
    }
  });

  await check('Queued query survives shutdown with exhausted pool', async () => {
    const database = await createReadyDatabase();

    const entered = deferred();
    const release = deferred();

    const holder = database.transaction(async () => {
      entered.resolve();

      await release.promise;
    });

    let queued;

    try {
      await entered.promise;

      queued = database.query('SELECT 101::integer AS value');

      await waitUntil(() => database.getStats().waiting === 1);

      const shutdown = database.close();

      assert.equal(database.getState(), 'closing');

      release.resolve();

      await holder;

      const result = await queued;

      assert.equal(result.rows[0].value, 101);

      await shutdown;

      assertClosed(database);
    } finally {
      release.resolve();

      await Promise.allSettled([holder, queued]);
    }
  });

  await check('Queued transaction survives shutdown with exhausted pool', async () => {
    const database = await createReadyDatabase();

    const entered = deferred();
    const release = deferred();

    const holder = database.transaction(async () => {
      entered.resolve();

      await release.promise;
    });

    let queued;

    try {
      await entered.promise;

      queued = database.transaction(async (tx) => {
        const result = await tx.query('SELECT 202::integer AS value');

        return result.rows[0].value;
      });

      await waitUntil(() => database.getStats().waiting === 1);

      const shutdown = database.close();

      assert.equal(database.getState(), 'closing');

      release.resolve();

      await holder;

      assert.equal(await queued, 202);

      await shutdown;

      assertClosed(database);
    } finally {
      release.resolve();

      await Promise.allSettled([holder, queued]);
    }
  });

  await check('New operations are rejected during shutdown', async () => {
    const database = await createReadyDatabase();

    const entered = deferred();
    const release = deferred();

    const holder = database.transaction(async () => {
      entered.resolve();

      await release.promise;
    });

    try {
      await entered.promise;

      const shutdown = database.close();

      await assert.rejects(database.query('SELECT 1'), isClosedError);

      await assert.rejects(
        database.transaction(async () => undefined),
        isClosedError,
      );

      await assert.rejects(database.initialize(), isClosedError);

      release.resolve();

      await holder;

      await shutdown;

      assertClosed(database);
    } finally {
      release.resolve();

      await Promise.allSettled([holder]);
    }
  });

  await check('Failed accepted operation does not prevent shutdown', async () => {
    const database = await createReadyDatabase();

    const query = database.query('SELECT 1 / 0 AS value');

    const rejected = assert.rejects(query, (error) => error instanceof DatabaseError);

    const shutdown = database.close();

    await rejected;

    await shutdown;

    assertClosed(database);
  });

  await check('Concurrent shutdown calls share one promise', async () => {
    const database = await createReadyDatabase();

    const query = database.query('SELECT pg_sleep(0.25), 303::integer AS value');

    const first = database.close();
    const second = database.close();
    const third = database.close();

    assert.strictEqual(first, second);
    assert.strictEqual(second, third);

    const result = await query;

    assert.equal(result.rows[0].value, 303);

    await Promise.all([first, second, third]);

    assertClosed(database);
  });

  await check('All runtime pools are fully closed', async () => {
    for (const database of databases) {
      assertClosed(database);
    }
  });

  console.log(`${passed} LIVE SHUTDOWN CHECKS PASSED`);
} finally {
  const cleanup = await Promise.allSettled(databases.map((database) => database.close()));

  assert.ok(
    cleanup.every((result) => result.status === 'fulfilled'),
    'Database shutdown cleanup failed',
  );

  console.log('SHUTDOWN TEST CLEANUP COMPLETED');
}
