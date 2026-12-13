import assert from 'node:assert/strict';

import { loadDatabaseEnv } from '../../dist/config/database-env.js';

import { createDatabase } from '../../dist/lib/database/database.js';

import { DatabaseError } from '../../dist/lib/database/errors.js';

if (process.env.DB_INTEGRATION_TEST !== 'schema-test' || process.env.NODE_ENV !== 'test') {
  throw new Error('Integration environment required');
}

const env = loadDatabaseEnv({
  ...process.env,
  DB_POOL_MAX: '3',
  DB_CONNECT_TIMEOUT_MS: '2000',
  DB_STATEMENT_TIMEOUT_MS: '2000',
  DB_LOCK_TIMEOUT_MS: '500',
  DB_IDLE_TRANSACTION_TIMEOUT_MS: '5000',
  DB_APPLICATION_NAME: 'xie-runtime-integration',
});

const url = new URL(env.DATABASE_URL);

assert.equal(url.hostname, 'postgres');
assert.equal(url.username, 'library_app');
assert.equal(url.pathname, '/xie_library');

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

async function expectError(operation, code) {
  await assert.rejects(operation, (error) => error instanceof DatabaseError && error.code === code);
}

try {
  await check('Initial lifecycle state', async () => {
    assert.equal(database.getState(), 'created');
  });

  await check('Queries before initialization rejected', async () => {
    await expectError(() => database.query('SELECT 1'), 'DATABASE_UNAVAILABLE');
  });

  await check('Concurrent initialization', async () => {
    const first = database.initialize();
    const second = database.initialize();

    assert.equal(first, second);

    await Promise.all([first, second]);

    assert.equal(database.getState(), 'ready');
  });

  await check('Repeated initialization', async () => {
    await database.initialize();
    assert.equal(database.getState(), 'ready');
  });

  await check('Actual PostgreSQL identity', async () => {
    const result = await database.query(`
      SELECT
        current_user AS username,
        session_user AS session_username,
        current_database() AS database_name,
        current_setting('server_version_num')::integer AS version
    `);

    const row = result.rows[0];

    assert.equal(row.username, 'library_app');
    assert.equal(row.session_username, 'library_app');
    assert.equal(row.database_name, 'xie_library');

    assert.ok(row.version >= 160000);
    assert.ok(row.version < 170000);
  });

  await check('Runtime session configuration', async () => {
    const result = await database.query(`
      SELECT
        current_setting('TimeZone') AS timezone,
        current_setting('search_path') AS search_path,
        current_setting('application_name') AS application_name
    `);

    const row = result.rows[0];

    assert.equal(row.timezone, 'UTC');

    assert.equal(row.search_path.replaceAll(' ', ''), 'pg_catalog,public');

    assert.equal(row.application_name, 'xie-runtime-integration');
  });

  await check('Parameterized text query', async () => {
    const result = await database.query('SELECT $1::text AS value', ['synthetic-runtime-value']);

    assert.equal(result.rows[0].value, 'synthetic-runtime-value');
  });

  await check('Parameterized numeric query', async () => {
    const result = await database.query('SELECT $1::integer + $2::integer AS value', [20, 22]);

    assert.equal(result.rows[0].value, 42);
  });

  await check('SQL-like input remains literal data', async () => {
    const value = "synthetic'; SELECT 42; --";

    const result = await database.query('SELECT $1::text AS value', [value]);

    assert.equal(result.rows[0].value, value);
  });

  await check('Multiple SQL statements rejected', async () => {
    await expectError(() => database.query('SELECT 1; SELECT 2'), 'DATABASE_ERROR');
  });

  await check('Application schema readable', async () => {
    const result = await database.query(`
      SELECT COUNT(*)::integer AS count
      FROM public.settings
    `);

    assert.equal(result.rows[0].count, 4);
  });

  await check('Migration metadata access denied', async () => {
    await expectError(
      () => database.query('SELECT COUNT(*) FROM library_meta.pgmigrations'),
      'DATABASE_PERMISSION_DENIED',
    );
  });

  await check('Audit log reading denied', async () => {
    await expectError(
      () => database.query('SELECT COUNT(*) FROM public.audit_log'),
      'DATABASE_PERMISSION_DENIED',
    );
  });

  await check('Restricted schema privileges', async () => {
    const result = await database.query(`
      SELECT
        has_schema_privilege(
          current_user, 'public', 'CREATE'
        ) AS can_create,
        has_database_privilege(
          current_user, current_database(), 'TEMP'
        ) AS can_create_temp
    `);

    assert.equal(result.rows[0].can_create, false);
    assert.equal(result.rows[0].can_create_temp, false);
  });

  await check('Statement timeout enforced', async () => {
    await expectError(() => database.query('SELECT pg_sleep(3)'), 'DATABASE_TIMEOUT');
  });

  await check('Queries recover after statement timeout', async () => {
    const result = await database.query('SELECT 1 AS value');

    assert.equal(result.rows[0].value, 1);
  });

  await check('Pool statistics', async () => {
    const stats = database.getStats();

    assert.ok(stats.total >= 1);
    assert.ok(stats.total <= 3);
    assert.equal(stats.total, stats.idle);
    assert.equal(stats.waiting, 0);
  });

  await check('Graceful concurrent shutdown', async () => {
    const first = database.close();
    const second = database.close();

    assert.equal(first, second);

    await Promise.all([first, second]);

    assert.equal(database.getState(), 'closed');
  });

  await check('Queries rejected after shutdown', async () => {
    await expectError(() => database.query('SELECT 1'), 'DATABASE_CLOSED');
  });

  await check('Transactions rejected after shutdown', async () => {
    await expectError(() => database.transaction(async () => undefined), 'DATABASE_CLOSED');
  });

  await check('Reinitialization after shutdown rejected', async () => {
    await expectError(() => database.initialize(), 'DATABASE_CLOSED');
  });

  console.log(`\n${passed} LIVE RUNTIME CHECKS PASSED`);
} finally {
  await database.close();
}
