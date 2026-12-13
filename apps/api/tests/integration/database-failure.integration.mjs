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
  DB_POOL_MAX: '1',
  DB_CONNECT_TIMEOUT_MS: '2000',
  DB_STATEMENT_TIMEOUT_MS: '5000',
  DB_LOCK_TIMEOUT_MS: '500',
  DB_IDLE_TRANSACTION_TIMEOUT_MS: '2000',
  DB_APPLICATION_NAME: 'xie-failure-target',
});

const url = new URL(env.DATABASE_URL);

if (
  url.hostname !== 'postgres' ||
  url.username !== 'library_app' ||
  url.pathname !== '/xie_library'
) {
  throw new Error('Unexpected integration database');
}

const logs = [];

const logger = {
  error(details, message) {
    logs.push({
      code: details.code,
      message,
    });

    console.error({
      code: details.code,
      message,
    });
  },
};

const database = createDatabase(env, logger);

const controller = createDatabase(
  {
    ...env,
    DB_APPLICATION_NAME: 'xie-failure-controller',
  },
  logger,
);

let passed = 0;

async function check(name, operation) {
  await operation();

  passed += 1;

  console.log(`PASS ${passed}: ${name}`);
}

async function waitFor(condition, timeoutMs = 5000) {
  const deadline = performance.now() + timeoutMs;

  while (performance.now() < deadline) {
    if (await condition()) {
      return;
    }

    await delay(50);
  }

  throw new Error('Condition timed out');
}

const expectedFailureCodes = Object.freeze({
  'Initialization failure:': 'DATABASE_UNAVAILABLE',
  'Query after failed initialization:': 'DATABASE_UNAVAILABLE',
  'Repeated failed initialization:': 'DATABASE_UNAVAILABLE',
  'Active query failure:': 'DATABASE_UNAVAILABLE',
  'Transaction connection failure:': 'DATABASE_UNAVAILABLE',
  'Idle transaction failure:': 'DATABASE_TIMEOUT',
});

async function observeFailure(operation, label) {
  assert.ok(Object.hasOwn(expectedFailureCodes, label), 'Missing expected failure classification');
  const started = performance.now();

  const result = await operation().then(
    () => ({
      succeeded: true,
    }),
    (error) => ({
      succeeded: false,
      normalized: error instanceof DatabaseError,
      code: error instanceof DatabaseError ? error.code : 'UNNORMALIZED',
      sanitized: error instanceof DatabaseError && error.message === error.code,
      retryable: error instanceof DatabaseError ? error.retryable : undefined,
    }),
  );

  console.log(label, {
    ...result,
    elapsedMs: Math.round(performance.now() - started),
  });

  assert.equal(result.succeeded, false);
  assert.equal(result.normalized, true);
  assert.equal(result.code, expectedFailureCodes[label]);
  assert.equal(result.sanitized, true);
  assert.equal(result.retryable, false);

  return result;
}

async function getPid(connection) {
  const result = await connection.query('SELECT pg_backend_pid() AS pid');

  return result.rows[0].pid;
}

async function terminateTarget(pid) {
  const result = await controller.query(
    `
      SELECT pg_terminate_backend(pid) AS terminated
      FROM pg_catalog.pg_stat_activity
      WHERE pid = $1
        AND usename = 'library_app'
        AND datname = 'xie_library'
        AND application_name = 'xie-failure-target'
        AND pid <> pg_backend_pid()
    `,
    [pid],
  );

  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].terminated, true);
}

async function waitForTargetState(pid, state) {
  await waitFor(async () => {
    const result = await controller.query(
      `
        SELECT state
        FROM pg_catalog.pg_stat_activity
        WHERE pid = $1
          AND application_name = 'xie-failure-target'
      `,
      [pid],
    );

    return result.rows[0]?.state === state;
  });
}

async function verifyRecovery() {
  const result = await database.query('SELECT 42 AS value');

  assert.equal(result.rows[0].value, 42);
}

async function getSetting() {
  const result = await controller.query(`
    SELECT value
    FROM public.settings
    WHERE key = 'duplicate_window_entry_only'
  `);

  assert.equal(result.rows.length, 1);

  return result.rows[0].value;
}

try {
  await controller.initialize();
  await database.initialize();

  const originalSetting = await getSetting();

  assert.equal(originalSetting, 600);

  await check('Initialization with unavailable endpoint', async () => {
    const unavailableUrl = new URL(env.DATABASE_URL);

    unavailableUrl.hostname = '127.0.0.1';
    unavailableUrl.port = '1';

    const unavailable = createDatabase(
      {
        ...env,
        DATABASE_URL: unavailableUrl.toString(),
      },
      logger,
    );

    try {
      const started = performance.now();

      await observeFailure(() => unavailable.initialize(), 'Initialization failure:');

      assert.ok(performance.now() - started < 6000);

      assert.equal(unavailable.getState(), 'failed');

      await observeFailure(
        () => unavailable.query('SELECT 1'),
        'Query after failed initialization:',
      );

      await observeFailure(() => unavailable.initialize(), 'Repeated failed initialization:');
    } finally {
      await unavailable.close();
    }

    assert.equal(unavailable.getState(), 'closed');
  });

  await check('Unexpected idle connection termination', async () => {
    const pid = await getPid(database);

    const previousLogCount = logs.length;

    await waitForTargetState(pid, 'idle');

    await terminateTarget(pid);

    await waitFor(() => database.getStats().total === 0 && logs.length > previousLogCount);

    assert.equal(database.getStats().idle, 0);
  });

  await check('Replacement connection after idle termination', async () => {
    await verifyRecovery();

    assert.equal(database.getState(), 'ready');
  });

  await check('Connection termination during active query', async () => {
    const pid = await getPid(database);

    const failure = observeFailure(
      () => database.query('SELECT pg_sleep(4)'),
      'Active query failure:',
    );

    // Attach a rejection handler immediately.
    void failure.catch(() => undefined);

    try {
      await waitForTargetState(pid, 'active');

      await terminateTarget(pid);
    } finally {
      await failure;
    }
  });

  await check('Recovery after active query termination', async () => {
    await verifyRecovery();
  });

  await check('Connection termination during transaction', async () => {
    await observeFailure(
      () =>
        database.transaction(async (transaction) => {
          await transaction.query(`
            UPDATE public.settings
            SET value = '601'::jsonb
            WHERE key = 'duplicate_window_entry_only'
          `);

          const pid = await getPid(transaction);

          await terminateTarget(pid);

          await transaction.query('SELECT 1');
        }),
      'Transaction connection failure:',
    );

    assert.equal(await getSetting(), originalSetting);
  });

  await check('Recovery after interrupted transaction', async () => {
    await verifyRecovery();
  });

  await check('Idle transaction timeout rolls back changes', async () => {
    await observeFailure(
      () =>
        database.transaction(async (transaction) => {
          await transaction.query(`
            UPDATE public.settings
            SET value = '602'::jsonb
            WHERE key = 'duplicate_window_entry_only'
          `);

          await delay(3000);

          await transaction.query('SELECT 1');
        }),
      'Idle transaction failure:',
    );

    assert.equal(await getSetting(), originalSetting);
  });

  await check('Recovery after idle transaction timeout', async () => {
    await verifyRecovery();
  });

  await check('Final pool integrity', async () => {
    const stats = database.getStats();

    assert.equal(stats.total, stats.idle);
    assert.equal(stats.waiting, 0);

    assert.equal(await getSetting(), originalSetting);
  });
} finally {
  await Promise.all([database.close(), controller.close()]);
}

assert.equal(database.getState(), 'closed');
assert.equal(controller.getState(), 'closed');

console.log(`\n${passed} LIVE FAILURE CHECKS PASSED`);

console.log('FAILURE TEST CLEANUP COMPLETED');
