import assert from 'node:assert/strict';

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
  DB_STATEMENT_TIMEOUT_MS: '2000',
  DB_LOCK_TIMEOUT_MS: '500',
  DB_APPLICATION_NAME: 'xie-privilege-integration',
});

const logger = {
  error() {},
  warn() {},
  info() {},
  debug() {},
};

const database = createDatabase(env, logger);

try {
  await assert.rejects(
    () => database.initialize(),
    (error) => error instanceof DatabaseError && error.code === 'DATABASE_IDENTITY_INVALID',
  );

  assert.equal(database.getState(), 'failed');

  console.log('PASS: Invalid database privileges rejected');
  console.log('PASS: Runtime initialization failed closed');
} finally {
  await database.close();
}

assert.equal(database.getState(), 'closed');

console.log('PASS: Runtime closed safely');
console.log('PRIVILEGE REJECTION CHECKS PASSED');
