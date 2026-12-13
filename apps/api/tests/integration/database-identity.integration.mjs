import assert from 'node:assert/strict';

import { loadDatabaseEnv } from '../../dist/config/database-env.js';
import { createDatabase } from '../../dist/lib/database/database.js';
import { DatabaseError } from '../../dist/lib/database/errors.js';

if (process.env.DB_INTEGRATION_TEST !== 'schema-test' || process.env.NODE_ENV !== 'test') {
  throw new Error('Isolated integration environment required');
}

const env = loadDatabaseEnv({
  ...process.env,
  DB_POOL_MAX: '1',
  DB_CONNECT_TIMEOUT_MS: '2000',
  DB_STATEMENT_TIMEOUT_MS: '3000',
  DB_LOCK_TIMEOUT_MS: '500',
  DB_IDLE_TRANSACTION_TIMEOUT_MS: '5000',
  DB_APPLICATION_NAME: 'xie-identity-integration',
});

const url = new URL(env.DATABASE_URL);

assert.equal(url.hostname, 'postgres');
assert.equal(url.username, 'library_app');
assert.equal(url.pathname, '/xie_library');

const database = createDatabase(env, {
  error(details, message) {
    console.error({
      code: details.code,
      message,
    });
  },
});

let passed = 0;

async function check(name, operation) {
  await operation();
  passed += 1;
  console.log(`PASS ${passed}: ${name}`);
}

async function expectIdentityFailure(operation) {
  await assert.rejects(operation, (error) => {
    return (
      error instanceof DatabaseError &&
      error.code === 'DATABASE_IDENTITY_INVALID' &&
      error.retryable === false
    );
  });
}

async function backendPid() {
  const result = await database.query('SELECT pg_backend_pid() AS pid');

  return result.rows[0].pid;
}

async function verifyCleanSession() {
  const result = await database.query(`
    SELECT
      current_user AS username,
      session_user AS session_username,
      current_setting('TimeZone') AS timezone,
      current_setting('search_path') AS search_path
  `);

  const row = result.rows[0];

  assert.equal(row.username, 'library_app');
  assert.equal(row.session_username, 'library_app');
  assert.equal(row.timezone, 'UTC');
  assert.equal(row.search_path.replaceAll(' ', ''), 'pg_catalog,public');
}

try {
  await database.initialize();

  await check('Initial verified session', async () => {
    assert.equal(database.getState(), 'ready');

    await verifyCleanSession();
  });

  await check('Timezone tampering blocks standalone query', async () => {
    const originalPid = await backendPid();

    await database.query("SELECT set_config('TimeZone', $1, false)", ['Asia/Kolkata']);

    await expectIdentityFailure(() => database.query('SELECT 1'));

    const replacementPid = await backendPid();

    assert.notEqual(replacementPid, originalPid);

    await verifyCleanSession();
  });

  await check('Search path tampering blocks standalone query', async () => {
    const originalPid = await backendPid();

    await database.query("SELECT set_config('search_path', $1, false)", ['public,pg_catalog']);

    await expectIdentityFailure(() => database.query('SELECT 1'));

    assert.notEqual(await backendPid(), originalPid);

    await verifyCleanSession();
  });

  await check('Timezone tampering prevents transaction callback', async () => {
    const originalPid = await backendPid();

    await database.query("SELECT set_config('TimeZone', $1, false)", ['Asia/Kolkata']);

    let callbackExecuted = false;

    await expectIdentityFailure(() =>
      database.transaction(async () => {
        callbackExecuted = true;
      }),
    );

    assert.equal(callbackExecuted, false);

    assert.notEqual(await backendPid(), originalPid);

    await verifyCleanSession();
  });

  await check('Search path tampering prevents transaction callback', async () => {
    const originalPid = await backendPid();

    await database.query("SELECT set_config('search_path', $1, false)", ['public']);

    let callbackExecuted = false;

    await expectIdentityFailure(() =>
      database.transaction(async () => {
        callbackExecuted = true;
      }),
    );

    assert.equal(callbackExecuted, false);

    assert.notEqual(await backendPid(), originalPid);

    await verifyCleanSession();
  });

  await check('Transaction-local timezone changes do not persist', async () => {
    await database.transaction(async (tx) => {
      const result = await tx.query("SELECT set_config('TimeZone', $1, true) AS value", [
        'Asia/Kolkata',
      ]);

      assert.equal(result.rows[0].value, 'Asia/Kolkata');
    });

    await verifyCleanSession();
  });

  await check('Rolled-back session changes do not persist', async () => {
    await assert.rejects(
      () =>
        database.transaction(async (tx) => {
          await tx.query("SELECT set_config('TimeZone', $1, false)", ['Asia/Kolkata']);

          throw new Error('Synthetic rollback');
        }),
      /Synthetic rollback/,
    );

    await verifyCleanSession();
  });

  await check('Repeated invalid sessions recover safely', async () => {
    for (let index = 0; index < 10; index += 1) {
      const originalPid = await backendPid();

      await database.query("SELECT set_config('TimeZone', $1, false)", ['Asia/Kolkata']);

      await expectIdentityFailure(() => database.query('SELECT 1'));

      assert.notEqual(await backendPid(), originalPid);
    }

    await verifyCleanSession();
  });

  await check('Pool integrity after identity failures', async () => {
    const stats = database.getStats();

    assert.equal(stats.total, 1);
    assert.equal(stats.idle, 1);
    assert.equal(stats.waiting, 0);
  });

  await check('Graceful shutdown after identity failures', async () => {
    await database.close();

    assert.equal(database.getState(), 'closed');
    assert.equal(database.getStats().total, 0);
  });

  console.log(`\n${passed} LIVE IDENTITY SECURITY CHECKS PASSED`);
} finally {
  await database.close();

  console.log('IDENTITY SECURITY CLEANUP COMPLETED');
}
