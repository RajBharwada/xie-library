import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readSchemaTestPrivateFile } from './schema-test-private-file.js';

import { validateRuntimeDatabaseUrl } from './schema-test-runtime-execution-env.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const PASSWORD = /^[a-f0-9]{64}$/;

export function parseRuntimeCredentials(content) {
  try {
    if (
      typeof content !== 'string' ||
      content.length === 0 ||
      content.includes('\0') ||
      !content.endsWith('\n')
    ) {
      throw new Error();
    }

    const values = Object.create(null);

    for (const line of content.slice(0, -1).split('\n')) {
      const match = /^([A-Za-z_][A-Za-z0-9_]*)=("(?:[^"\\]|\\.)*")$/.exec(line);

      if (!match || Object.hasOwn(values, match[1])) {
        throw new Error();
      }

      const value = JSON.parse(match[2]);

      if (
        typeof value !== 'string' ||
        Array.from(value).some((character) => {
          const code = character.codePointAt(0);
          return (code >= 0 && code <= 31) || code === 127;
        })
      ) {
        throw new Error();
      }

      values[match[1]] = value;
    }

    const passwords = [
      values.POSTGRES_PASSWORD,
      values.LIBRARY_MIGRATE_PASSWORD,
      values.LIBRARY_APP_PASSWORD,
    ];

    if (
      values.COMPOSE_PROJECT_NAME !== 'xie-library-schema-test' ||
      values.NODE_ENV !== 'development' ||
      values.POSTGRES_DB !== 'xie_library' ||
      values.POSTGRES_USER !== 'library_bootstrap' ||
      values.POSTGRES_HOST !== 'postgres' ||
      values.POSTGRES_PORT !== '5432' ||
      passwords.some((value) => typeof value !== 'string' || !PASSWORD.test(value)) ||
      new Set(passwords).size !== passwords.length
    ) {
      throw new Error();
    }

    const databaseUrl = validateRuntimeDatabaseUrl(values.DATABASE_URL);

    if (
      new URL(databaseUrl).password !== values.LIBRARY_APP_PASSWORD ||
      values.MIGRATE_DATABASE_URL !==
        `postgresql://library_migrate:${values.LIBRARY_MIGRATE_PASSWORD}@postgres:5432/xie_library`
    ) {
      throw new Error();
    }

    return Object.freeze({ databaseUrl });
  } catch {
    throw new Error('Invalid isolated runtime credentials');
  }
}

export function loadRuntimeCredentials() {
  return parseRuntimeCredentials(readSchemaTestPrivateFile(resolve(ROOT, '.env.schema-test')));
}
