import { describe, expect, it } from 'vitest';

import { loadDatabaseEnv } from '../../src/config/database-env.js';

const VALID_URL = 'postgresql://library_app:test-password@postgres:5432/xie_library';

function validEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: VALID_URL,
    ...overrides,
  };
}

describe('Database environment configuration', () => {
  it('loads a valid application database URL', () => {
    expect(loadDatabaseEnv(validEnv()).DATABASE_URL).toBe(VALID_URL);
  });

  it('applies all default settings', () => {
    expect(loadDatabaseEnv(validEnv())).toEqual({
      DATABASE_URL: VALID_URL,
      DB_POOL_MAX: 10,
      DB_POOL_IDLE_TIMEOUT_MS: 30000,
      DB_CONNECT_TIMEOUT_MS: 5000,
      DB_STATEMENT_TIMEOUT_MS: 15000,
      DB_LOCK_TIMEOUT_MS: 5000,
      DB_IDLE_TRANSACTION_TIMEOUT_MS: 10000,
      DB_APPLICATION_NAME: 'xie-library-api',
    });
  });

  it('accepts the postgres protocol alias', () => {
    expect(() =>
      loadDatabaseEnv(
        validEnv({
          DATABASE_URL: VALID_URL.replace('postgresql:', 'postgres:'),
        }),
      ),
    ).not.toThrow();
  });

  it('accepts percent-encoded passwords', () => {
    expect(() =>
      loadDatabaseEnv(
        validEnv({
          DATABASE_URL: 'postgresql://library_app:test%40password@postgres:5432/xie_library',
        }),
      ),
    ).not.toThrow();
  });

  it('accepts an omitted port', () => {
    expect(() =>
      loadDatabaseEnv(
        validEnv({
          DATABASE_URL: 'postgresql://library_app:test-password@postgres/xie_library',
        }),
      ),
    ).not.toThrow();
  });

  it('requires a database URL', () => {
    expect(() => loadDatabaseEnv({})).toThrow('DATABASE_URL');
  });

  it.each([
    '',
    'not-a-url',
    'https://library_app:password@postgres/xie_library',
    'postgresql://library_bootstrap:password@postgres/xie_library',
    'postgresql://library_migrate:password@postgres/xie_library',
    'postgresql://postgres:password@postgres/xie_library',
    'postgresql://library_app@postgres/xie_library',
    'postgresql://library_app:password@postgres/other_database',
    'postgresql://library_app:password@postgres:0/xie_library',
    'postgresql://library_app:password@postgres:65536/xie_library',
    'postgresql://library_app:password@postgres/xie_library?sslmode=disable',
    'postgresql://library_app:password@postgres/xie_library#fragment',
    'postgresql://library_app:%ZZ@postgres/xie_library',
  ])('rejects invalid database URL: %s', (url) => {
    expect(() => loadDatabaseEnv(validEnv({ DATABASE_URL: url }))).toThrow('DATABASE_URL');
  });

  it('accepts custom pool configuration', () => {
    const env = loadDatabaseEnv(
      validEnv({
        DB_POOL_MAX: '20',
        DB_POOL_IDLE_TIMEOUT_MS: '60000',
        DB_CONNECT_TIMEOUT_MS: '10000',
        DB_STATEMENT_TIMEOUT_MS: '30000',
        DB_LOCK_TIMEOUT_MS: '10000',
        DB_IDLE_TRANSACTION_TIMEOUT_MS: '20000',
        DB_APPLICATION_NAME: 'xie-test-api',
      }),
    );

    expect(env.DB_POOL_MAX).toBe(20);
    expect(env.DB_POOL_IDLE_TIMEOUT_MS).toBe(60000);
    expect(env.DB_CONNECT_TIMEOUT_MS).toBe(10000);
    expect(env.DB_STATEMENT_TIMEOUT_MS).toBe(30000);
    expect(env.DB_LOCK_TIMEOUT_MS).toBe(10000);
    expect(env.DB_IDLE_TRANSACTION_TIMEOUT_MS).toBe(20000);
    expect(env.DB_APPLICATION_NAME).toBe('xie-test-api');
  });

  it.each([
    ['DB_POOL_MAX', '0'],
    ['DB_POOL_MAX', '51'],
    ['DB_POOL_MAX', '1.5'],
    ['DB_POOL_MAX', 'invalid'],
    ['DB_POOL_MAX', ''],
    ['DB_POOL_IDLE_TIMEOUT_MS', '999'],
    ['DB_POOL_IDLE_TIMEOUT_MS', '300001'],
    ['DB_CONNECT_TIMEOUT_MS', '999'],
    ['DB_CONNECT_TIMEOUT_MS', '30001'],
    ['DB_STATEMENT_TIMEOUT_MS', '999'],
    ['DB_STATEMENT_TIMEOUT_MS', '120001'],
    ['DB_LOCK_TIMEOUT_MS', '99'],
    ['DB_LOCK_TIMEOUT_MS', '30001'],
    ['DB_IDLE_TRANSACTION_TIMEOUT_MS', '999'],
    ['DB_IDLE_TRANSACTION_TIMEOUT_MS', '120001'],
    ['DB_APPLICATION_NAME', ''],
    ['DB_APPLICATION_NAME', 'invalid application'],
    ['DB_APPLICATION_NAME', 'a'.repeat(64)],
  ])('rejects invalid %s configuration', (field, value) => {
    expect(() => loadDatabaseEnv(validEnv({ [field]: value }))).toThrow(field);
  });

  it('rejects a lock timeout equal to statement timeout', () => {
    expect(() =>
      loadDatabaseEnv(
        validEnv({
          DB_LOCK_TIMEOUT_MS: '15000',
          DB_STATEMENT_TIMEOUT_MS: '15000',
        }),
      ),
    ).toThrow('DB_LOCK_TIMEOUT_MS');
  });

  it('rejects a lock timeout above statement timeout', () => {
    expect(() =>
      loadDatabaseEnv(
        validEnv({
          DB_LOCK_TIMEOUT_MS: '20000',
          DB_STATEMENT_TIMEOUT_MS: '15000',
        }),
      ),
    ).toThrow('DB_LOCK_TIMEOUT_MS');
  });

  it('does not expose credentials in validation errors', () => {
    const password = 'synthetic-sensitive-password';

    expect(() =>
      loadDatabaseEnv(
        validEnv({
          DATABASE_URL: `postgresql://library_bootstrap:${password}@postgres/xie_library`,
        }),
      ),
    ).toThrow(/^Invalid database configuration: DATABASE_URL$/);
  });

  it('does not retain unrelated environment variables', () => {
    const env = loadDatabaseEnv(
      validEnv({
        MIGRATE_DATABASE_URL: 'synthetic-migration-url',
        POSTGRES_PASSWORD: 'synthetic-bootstrap-password',
      }),
    );

    expect(env).not.toHaveProperty('MIGRATE_DATABASE_URL');
    expect(env).not.toHaveProperty('POSTGRES_PASSWORD');
  });
});
