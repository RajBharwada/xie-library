export const MIGRATION_CONFIG = Object.freeze({
  databaseName: 'xie_library',
  migrationRole: 'library_migrate',
  applicationSchema: 'public',
  metadataSchema: 'library_meta',
  metadataTable: 'pgmigrations',
  migrationsDirectory: 'db/migrations',
  databaseUrlVariable: 'MIGRATE_DATABASE_URL',
});

export function validateMigrationUrl(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('Migration database URL is missing');
  }

  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid migration database URL');
  }

  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error('Invalid migration database protocol');
  }

  if (url.username !== MIGRATION_CONFIG.migrationRole) {
    throw new Error('Invalid migration database role');
  }

  if (url.pathname !== `/${MIGRATION_CONFIG.databaseName}`) {
    throw new Error('Invalid migration database name');
  }

  if (!url.hostname || !url.password) {
    throw new Error('Incomplete migration database credentials');
  }

  if (url.search || url.hash) {
    throw new Error('Unsupported migration database URL options');
  }

  return value;
}
