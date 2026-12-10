import { describe, expect, it } from 'vitest';

import { MIGRATION_CONFIG, validateMigrationUrl } from '../../../../db/scripts/migration-config.js';

const VALID_URL = 'postgresql://library_migrate:synthetic-password@postgres:5432/xie_library';

describe('Migration configuration', () => {
  it('uses the dedicated migration role', () => {
    expect(MIGRATION_CONFIG.migrationRole).toBe('library_migrate');
  });

  it('uses a separate metadata schema', () => {
    expect(MIGRATION_CONFIG.metadataSchema).toBe('library_meta');

    expect(MIGRATION_CONFIG.metadataSchema).not.toBe(MIGRATION_CONFIG.applicationSchema);
  });

  it('uses the dedicated migration URL variable', () => {
    expect(MIGRATION_CONFIG.databaseUrlVariable).toBe('MIGRATE_DATABASE_URL');
  });

  it('freezes the migration configuration', () => {
    expect(Object.isFrozen(MIGRATION_CONFIG)).toBe(true);
  });

  it('accepts a valid migration URL', () => {
    expect(validateMigrationUrl(VALID_URL)).toBe(VALID_URL);
  });

  it('accepts the postgres protocol alias', () => {
    const url = VALID_URL.replace('postgresql:', 'postgres:');

    expect(validateMigrationUrl(url)).toBe(url);
  });

  it('accepts an encoded password', () => {
    const url = VALID_URL.replace('synthetic-password', 'synthetic%40password%23test');

    expect(validateMigrationUrl(url)).toBe(url);
  });

  it.each([undefined, null, '', 123])('rejects missing or invalid input %s', (value) => {
    expect(() => validateMigrationUrl(value)).toThrow('Migration database URL is missing');
  });

  it('rejects malformed URLs', () => {
    expect(() => validateMigrationUrl('invalid-url')).toThrow('Invalid migration database URL');
  });

  it.each(['https:', 'mysql:', 'ftp:'])('rejects protocol %s', (protocol) => {
    expect(() => validateMigrationUrl(VALID_URL.replace('postgresql:', protocol))).toThrow(
      'Invalid migration database protocol',
    );
  });

  it.each(['library_app', 'library_bootstrap', 'postgres'])(
    'rejects unauthorized role %s',
    (role) => {
      expect(() => validateMigrationUrl(VALID_URL.replace('library_migrate', role))).toThrow(
        'Invalid migration database role',
      );
    },
  );

  it('rejects another database', () => {
    expect(() =>
      validateMigrationUrl(VALID_URL.replace('/xie_library', '/another_database')),
    ).toThrow('Invalid migration database name');
  });

  it('rejects missing passwords', () => {
    expect(() => validateMigrationUrl(VALID_URL.replace(':synthetic-password', ''))).toThrow(
      'Incomplete migration database credentials',
    );
  });

  it('rejects connection query parameters', () => {
    expect(() => validateMigrationUrl(`${VALID_URL}?sslmode=disable`)).toThrow(
      'Unsupported migration database URL options',
    );
  });

  it('rejects URL fragments', () => {
    expect(() => validateMigrationUrl(`${VALID_URL}#fragment`)).toThrow(
      'Unsupported migration database URL options',
    );
  });

  it('does not expose credentials in errors', () => {
    expect(() => validateMigrationUrl(VALID_URL.replace('library_migrate', 'library_app'))).toThrow(
      /^Invalid migration database role$/,
    );
  });
});
