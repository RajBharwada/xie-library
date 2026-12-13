import assert from 'node:assert/strict';

import { loadDatabaseEnv } from '../../dist/config/database-env.js';
import { createDatabase } from '../../dist/lib/database/database.js';

if (process.env.DB_INTEGRATION_TEST !== 'schema-test' || process.env.NODE_ENV !== 'test') {
  throw new Error('Isolated integration environment required');
}

const env = loadDatabaseEnv({
  ...process.env,
  DB_POOL_MAX: '2',
  DB_CONNECT_TIMEOUT_MS: '2000',
  DB_STATEMENT_TIMEOUT_MS: '2000',
  DB_LOCK_TIMEOUT_MS: '500',
  DB_APPLICATION_NAME: 'xie-privilege-recovery',
});

const logger = {
  error() {},
  warn() {},
  info() {},
  debug() {},
};

const database = createDatabase(env, logger);

try {
  await database.initialize();

  assert.equal(database.getState(), 'ready');

  const result = await database.query('SELECT current_user AS identity');

  assert.equal(result.rows[0]?.identity, 'library_app');

  console.log('PASS: Restricted database identity accepted');
  console.log('PASS: Application query executed');
} finally {
  await database.close();
}

assert.equal(database.getState(), 'closed');

console.log('PRIVILEGE RECOVERY CHECKS PASSED');
