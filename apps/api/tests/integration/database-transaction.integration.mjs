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
  DB_STATEMENT_TIMEOUT_MS: '2000',
  DB_LOCK_TIMEOUT_MS: '500',
  DB_IDLE_TRANSACTION_TIMEOUT_MS: '5000',
  DB_APPLICATION_NAME: 'xie-transaction-integration',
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

const SETTING_KEY = 'duplicate_window_entry_only';

let originalValue;
let alternateValue;
let passed = 0;

async function check(name, operation) {
  await operation();

  passed += 1;

  console.log(`PASS ${passed}: ${name}`);
}

async function expectError(operation, code) {
  await assert.rejects(operation, (error) => error instanceof DatabaseError && error.code === code);
}

async function readSetting(queryable = database) {
  const result = await queryable.query(
    `SELECT value
     FROM public.settings
     WHERE key = $1`,
    [SETTING_KEY],
  );

  assert.equal(result.rows.length, 1);

  return result.rows[0].value;
}

async function writeSetting(queryable, value) {
  const result = await queryable.query(
    `UPDATE public.settings
     SET value = $2::jsonb
     WHERE key = $1`,
    [SETTING_KEY, JSON.stringify(value)],
  );

  assert.equal(result.rowCount, 1);
}

try {
  await database.initialize();

  originalValue = await readSetting();

  assert.ok(Number.isInteger(originalValue));

  assert.ok(originalValue >= 1 && originalValue <= 86400);

  alternateValue = originalValue === 600 ? 601 : 600;

  await check('Transaction returns callback result', async () => {
    const result = await database.transaction(async () => 'synthetic-result');

    assert.equal(result, 'synthetic-result');
  });

  await check('Parameterized transaction query', async () => {
    const result = await database.transaction(async (transaction) => {
      return transaction.query('SELECT $1::integer AS value', [42]);
    });

    assert.equal(result.rows[0].value, 42);
  });

  await check('Successful transaction commits', async () => {
    await database.transaction(async (transaction) => {
      await writeSetting(transaction, alternateValue);

      assert.equal(await readSetting(transaction), alternateValue);
    });

    assert.equal(await readSetting(), alternateValue);
  });

  await check('Original setting restored by commit', async () => {
    await database.transaction(async (transaction) => {
      await writeSetting(transaction, originalValue);
    });

    assert.equal(await readSetting(), originalValue);
  });

  await check('Application failure rolls back changes', async () => {
    const failure = new Error('Synthetic application failure');

    await assert.rejects(
      () =>
        database.transaction(async (transaction) => {
          await writeSetting(transaction, alternateValue);

          throw failure;
        }),
      (error) => error === failure,
    );

    assert.equal(await readSetting(), originalValue);
  });

  await check('Constraint violation rolls back changes', async () => {
    await expectError(
      () =>
        database.transaction(async (transaction) => {
          await writeSetting(transaction, alternateValue);

          await writeSetting(transaction, -1);
        }),
      'DATABASE_CONSTRAINT_VIOLATION',
    );

    assert.equal(await readSetting(), originalValue);
  });

  await check('Swallowed SQL failure cannot commit', async () => {
    await expectError(
      () =>
        database.transaction(async (transaction) => {
          await writeSetting(transaction, alternateValue);

          await transaction.query('SELECT 1 / 0').catch(() => undefined);
        }),
      'DATABASE_TRANSACTION_FAILED',
    );

    assert.equal(await readSetting(), originalValue);
  });

  await check('Further queries after failure rejected', async () => {
    await expectError(
      () =>
        database.transaction(async (transaction) => {
          await transaction.query('SELECT 1 / 0').catch(() => undefined);

          await expectError(() => transaction.query('SELECT 1'), 'DATABASE_TRANSACTION_FAILED');
        }),
      'DATABASE_TRANSACTION_FAILED',
    );
  });

  for (const isolationLevel of ['read committed', 'repeatable read', 'serializable']) {
    await check(`Isolation level: ${isolationLevel}`, async () => {
      await database.transaction(
        async (transaction) => {
          const result = await transaction.query('SHOW transaction_isolation');

          assert.equal(result.rows[0].transaction_isolation, isolationLevel);
        },
        { isolationLevel },
      );
    });
  }

  await check('Read-only transaction configuration', async () => {
    await database.transaction(
      async (transaction) => {
        const result = await transaction.query('SHOW transaction_read_only');

        assert.equal(result.rows[0].transaction_read_only, 'on');
      },
      { readOnly: true },
    );
  });

  await check('Read-only transaction rejects writes', async () => {
    await expectError(
      () =>
        database.transaction(
          async (transaction) => {
            await writeSetting(transaction, alternateValue);
          },
          { readOnly: true },
        ),
      'DATABASE_ERROR',
    );

    assert.equal(await readSetting(), originalValue);
  });

  await check('Uncommitted changes remain invisible externally', async () => {
    const failure = new Error('Synthetic isolation rollback');

    await assert.rejects(
      () =>
        database.transaction(async (transaction) => {
          await writeSetting(transaction, alternateValue);

          assert.equal(await readSetting(transaction), alternateValue);

          assert.equal(await readSetting(database), originalValue);

          throw failure;
        }),
      (error) => error === failure,
    );

    assert.equal(await readSetting(), originalValue);
  });

  await check('Statement timeout rolls back changes', async () => {
    await expectError(
      () =>
        database.transaction(async (transaction) => {
          await writeSetting(transaction, alternateValue);

          await transaction.query('SELECT pg_sleep(3)');
        }),
      'DATABASE_TIMEOUT',
    );

    assert.equal(await readSetting(), originalValue);
  });

  await check('Permission failure rolls back changes', async () => {
    await expectError(
      () =>
        database.transaction(async (transaction) => {
          await writeSetting(transaction, alternateValue);

          await transaction.query('SELECT * FROM library_meta.pgmigrations');
        }),
      'DATABASE_PERMISSION_DENIED',
    );

    assert.equal(await readSetting(), originalValue);
  });

  await check('Multiple statements rejected inside transaction', async () => {
    await expectError(
      () =>
        database.transaction(async (transaction) => {
          await transaction.query('SELECT 1; SELECT 2');
        }),
      'DATABASE_ERROR',
    );
  });

  await check('Completed transaction context cannot be reused', async () => {
    let saved;

    await database.transaction(async (transaction) => {
      saved = transaction;
    });

    assert.ok(saved);

    await expectError(() => saved.query('SELECT 1'), 'DATABASE_CLOSED');
  });

  await check('Rolled-back transaction context cannot be reused', async () => {
    let saved;

    const failure = new Error('Synthetic rollback');

    await assert.rejects(
      () =>
        database.transaction(async (transaction) => {
          saved = transaction;

          throw failure;
        }),
      (error) => error === failure,
    );

    assert.ok(saved);

    await expectError(() => saved.query('SELECT 1'), 'DATABASE_CLOSED');
  });

  await check('Transaction recovery after previous failures', async () => {
    const result = await database.transaction(async (transaction) => {
      return transaction.query('SELECT 42 AS value');
    });

    assert.equal(result.rows[0].value, 42);
  });

  await check('No checked-out connections remain', async () => {
    const stats = database.getStats();

    assert.ok(stats.total >= 1);
    assert.ok(stats.total <= 3);

    assert.equal(stats.total, stats.idle);
    assert.equal(stats.waiting, 0);
  });

  await check('Original database setting preserved', async () => {
    assert.equal(await readSetting(), originalValue);
  });
} finally {
  try {
    if (database.getState() === 'ready' && originalValue !== undefined) {
      const currentValue = await readSetting();

      if (currentValue !== originalValue) {
        await writeSetting(database, originalValue);
      }

      assert.equal(await readSetting(), originalValue);

      console.log('Original setting verified');
    }
  } finally {
    await database.close();
  }
}

assert.equal(database.getState(), 'closed');

console.log(`\n${passed} LIVE TRANSACTION CHECKS PASSED`);

console.log('TRANSACTION CLEANUP COMPLETED');
