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
  DB_APPLICATION_NAME: 'xie-replacement-integration',
});

const url = new URL(env.DATABASE_URL);

if (
  url.hostname !== 'postgres' ||
  url.username !== 'library_app' ||
  url.pathname !== '/xie_library'
) {
  throw new Error('Unexpected integration database');
}

const database = createDatabase(env, {
  error(details, message) {
    console.error({
      code: details.code,
      message,
    });
  },
});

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

async function session(connection) {
  const result = await connection.query(`
    SELECT
      pg_backend_pid() AS pid,
      current_user AS username,
      current_setting('TimeZone') AS timezone,
      current_setting('search_path') AS search_path
  `);

  assert.equal(result.rows.length, 1);

  return result.rows[0];
}

function assertCleanSession(row) {
  assert.equal(row.username, 'library_app');
  assert.equal(row.timezone, 'UTC');

  assert.equal(row.search_path.replaceAll(' ', ''), 'pg_catalog,public');
}

async function expectIdentityFailure(operation) {
  await assert.rejects(
    operation,
    (error) =>
      error instanceof DatabaseError &&
      error.code === 'DATABASE_IDENTITY_INVALID' &&
      error.message === error.code &&
      error.retryable === false,
  );
}

async function runIsolationScenario(parameter, value, useTransaction) {
  const release = deferred();

  const ready = [deferred(), deferred()];

  const workers = ready.map((signal) =>
    database.transaction(async (transaction) => {
      const before = await session(transaction);

      assertCleanSession(before);

      signal.resolve(before.pid);

      await release.promise;

      const after = await session(transaction);

      assertCleanSession(after);

      assert.equal(after.pid, before.pid);

      return after.pid;
    }),
  );

  const completion = Promise.allSettled(workers);

  let timer;
  let workerResults;

  try {
    const healthyPids = await Promise.race([
      Promise.all(ready.map((signal) => signal.promise)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Worker startup timed out')), 5000);
      }),
      Promise.race(workers).then(() => {
        throw new Error('Worker completed prematurely');
      }),
    ]);

    clearTimeout(timer);

    assert.equal(new Set(healthyPids).size, 2);

    await check('Two independent healthy sessions held', async () => {
      const stats = database.getStats();

      assert.equal(stats.total - stats.idle, 2);
      assert.ok(stats.total >= 2);
      assert.ok(stats.total <= 3);
      assert.ok(stats.idle <= 1);
      assert.equal(stats.waiting, 0);
    });

    const original = await session(database);

    assertCleanSession(original);

    assert.ok(!healthyPids.includes(original.pid));

    await check('Third independent session established', async () => {
      assert.equal(database.getStats().total, 3);
      assert.equal(database.getStats().idle, 1);
    });

    const changed = await database.query('SELECT set_config($1, $2, false) AS value', [
      parameter,
      value,
    ]);

    assert.equal(changed.rows[0].value, value);

    let callbackExecuted = false;

    await check('Invalid session rejected', async () => {
      if (useTransaction) {
        await expectIdentityFailure(() =>
          database.transaction(async () => {
            callbackExecuted = true;
          }),
        );

        assert.equal(callbackExecuted, false);
      } else {
        await expectIdentityFailure(() => database.query('SELECT 42'));
      }
    });

    await check('Only invalid connection discarded', async () => {
      assert.equal(database.getStats().total, 2);
      assert.equal(database.getStats().idle, 0);
      assert.equal(database.getState(), 'ready');
    });

    await check('Replacement connection independently verified', async () => {
      const replacement = await session(database);

      assertCleanSession(replacement);

      assert.notEqual(replacement.pid, original.pid);

      assert.ok(!healthyPids.includes(replacement.pid));

      assert.equal(database.getStats().total, 3);
      assert.equal(database.getStats().idle, 1);
    });

    await check('Replacement executes application queries', async () => {
      const result = await database.query('SELECT $1::integer AS value', [42]);

      assert.equal(result.rows[0].value, 42);
    });
  } finally {
    clearTimeout(timer);

    release.resolve();

    workerResults = await completion;
  }

  await check('Healthy transactions unaffected', async () => {
    for (const result of workerResults) {
      assert.equal(result.status, 'fulfilled');
    }
  });

  await check('Pool integrity preserved', async () => {
    const stats = database.getStats();

    assert.equal(stats.total, 3);
    assert.equal(stats.idle, 3);
    assert.equal(stats.waiting, 0);
  });
}

try {
  await database.initialize();

  console.log('\n=== TIMEZONE ISOLATION ===');

  await runIsolationScenario('TimeZone', 'Asia/Kolkata', false);

  console.log('\n=== SEARCH PATH ISOLATION ===');

  await runIsolationScenario('search_path', 'public,pg_catalog', true);

  await check('Concurrent workload after replacements', async () => {
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, index) =>
        database.query('SELECT $1::integer AS value', [index]),
      ),
    );

    assert.deepEqual(
      results.map((result) => result.rows[0].value),
      Array.from({ length: 60 }, (_, index) => index),
    );
  });

  await check('Final pool integrity', async () => {
    const stats = database.getStats();

    assert.equal(stats.total, stats.idle);
    assert.equal(stats.waiting, 0);
    assert.ok(stats.total <= 3);
  });
} finally {
  await database.close();
}

assert.equal(database.getState(), 'closed');
assert.equal(database.getStats().total, 0);

console.log(`\n${passed} LIVE REPLACEMENT CHECKS PASSED`);
console.log('REPLACEMENT TEST CLEANUP COMPLETED');
