import { fileURLToPath } from 'node:url';

import pg from 'pg';
import { runner } from 'node-pg-migrate';

import { MIGRATION_CONFIG, validateMigrationUrl } from './migration-config.js';

import { verifyMigrationConnection } from './migration-preflight.js';

const { Client } = pg;

const migrationsDirectory = fileURLToPath(new URL('../migrations/', import.meta.url));

const supportedCommands = new Set(['check', 'up']);

const migrationLogger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  log() {},
};

async function main() {
  const command = process.argv[2];

  if (process.argv.length !== 3 || !supportedCommands.has(command)) {
    console.error('Usage: migrate.js <check|up>');
    process.exitCode = 1;
    return;
  }

  if (process.env.NODE_ENV !== 'development') {
    console.error('Migration runner currently supports development only');
    process.exitCode = 1;
    return;
  }

  let client;
  let stage = 'configuration';

  try {
    const connectionString = validateMigrationUrl(
      process.env[MIGRATION_CONFIG.databaseUrlVariable],
    );

    client = new Client({
      connectionString,
      application_name: 'xie-library-migrations',
      connectionTimeoutMillis: 10000,
      statement_timeout: 120000,
      lock_timeout: 10000,
      idle_in_transaction_session_timeout: 60000,
      ssl: false,
    });

    stage = 'database connection';

    await client.connect();

    stage = 'privilege verification';

    await verifyMigrationConnection(client);

    console.log('Database identity and privilege checks passed');

    if (command === 'check') {
      return;
    }

    stage = 'migration execution';

    const appliedMigrations = await runner({
      dbClient: client,
      dir: migrationsDirectory,
      schema: MIGRATION_CONFIG.applicationSchema,
      migrationsSchema: MIGRATION_CONFIG.metadataSchema,
      migrationsTable: MIGRATION_CONFIG.metadataTable,
      direction: 'up',
      checkOrder: true,
      singleTransaction: true,
      noLock: false,
      advisoryLockMode: 'fail',
      createSchema: false,
      createMigrationsSchema: false,
      fake: false,
      dryRun: false,
      verbose: false,
      ignorePattern: '^(?![0-9]{3}_[a-z0-9_]+\\.sql$).*',
      migrationLoaderStrategies: [
        {
          extensions: ['.sql'],
          loader: 'legacySql',
        },
      ],
      logger: migrationLogger,
    });

    console.log(`Migration execution completed: ${appliedMigrations.length} applied`);
  } catch {
    console.error(`Migration failed during ${stage}`);
    process.exitCode = 1;
  } finally {
    if (client) {
      try {
        await client.end();
      } catch {
        console.error('Database connection cleanup failed');
        process.exitCode = 1;
      }
    }
  }
}

await main();
