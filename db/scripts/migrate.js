import { fileURLToPath } from 'node:url';

import pg from 'pg';
import { runner } from 'node-pg-migrate';

import { parseMigrationCommand } from './migration-command.js';
import { MIGRATION_CONFIG, validateMigrationUrl } from './migration-config.js';
import { verifyMigrationConnection } from './migration-preflight.js';
import { verifyRollbackTarget } from './rollback-guard.js';

const { Client } = pg;

const migrationsDirectory = fileURLToPath(new URL('../migrations/', import.meta.url));

const migrationLogger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  log() {},
};

async function main() {
  let command;

  try {
    command = parseMigrationCommand(
      process.argv.slice(2),
      process.env.NODE_ENV,
      process.env.ALLOW_MIGRATION_ROLLBACK === 'true',
    );
  } catch {
    console.error('Migration command rejected by policy');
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

    if (command === 'down') {
      stage = 'rollback target verification';

      await verifyRollbackTarget(client);

      console.log('Disposable rollback target verified');
    }

    stage = 'migration execution';

    const executedMigrations = await runner({
      dbClient: client,
      dir: migrationsDirectory,
      schema: MIGRATION_CONFIG.applicationSchema,
      migrationsSchema: MIGRATION_CONFIG.metadataSchema,
      migrationsTable: MIGRATION_CONFIG.metadataTable,
      direction: command,
      ...(command === 'down' ? { count: 1 } : {}),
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

    if (command === 'down') {
      console.log(`Migration rollback completed: ${executedMigrations.length} reverted`);
    } else {
      console.log(`Migration execution completed: ${executedMigrations.length} applied`);
    }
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
