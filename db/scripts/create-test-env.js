import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = fileURLToPath(new URL('../../', import.meta.url));

const profiles = {
  'schema-test': {
    project: 'xie-library-schema-test',
    port: '18081',
  },
  'fresh-test': {
    project: 'xie-library-fresh-test',
    port: '18082',
  },
  'legacy-test': {
    project: 'xie-library-legacy-test',
    port: '18083',
  },
  'partial-test': {
    project: 'xie-library-partial-test',
    port: '18084',
  },
};

function secret() {
  return randomBytes(32).toString('hex');
}

function main() {
  const profile = process.argv[2];

  if (process.argv.length !== 3 || !Object.hasOwn(profiles, profile)) {
    throw new Error(
      'Usage: node db/scripts/create-test-env.js ' +
        '<schema-test|fresh-test|legacy-test|partial-test>',
    );
  }

  const config = profiles[profile];

  const target = resolve(root, `.env.${profile}`);

  if (existsSync(target)) {
    throw new Error(`Refusing to overwrite .env.${profile}`);
  }

  const template = dotenv.parse(readFileSync(resolve(root, '.env.example')));

  const bootstrapPassword = secret();
  const migratePassword = secret();
  const appPassword = secret();

  const values = {
    ...template,

    NODE_ENV: 'development',

    APP_ORIGIN: `http://localhost:${config.port}`,

    API_HOST: '127.0.0.1',
    API_PORT: '3000',

    POSTGRES_DB: 'xie_library',
    POSTGRES_USER: 'library_bootstrap',

    POSTGRES_PASSWORD: bootstrapPassword,

    LIBRARY_MIGRATE_PASSWORD: migratePassword,

    LIBRARY_APP_PASSWORD: appPassword,

    POSTGRES_HOST: 'postgres',
    POSTGRES_PORT: '5432',

    DATABASE_URL: `postgresql://library_app:${appPassword}` + '@postgres:5432/xie_library',

    MIGRATE_DATABASE_URL:
      `postgresql://library_migrate:${migratePassword}` + '@postgres:5432/xie_library',

    SESSION_SECRET: secret(),
    OTP_HMAC_SECRET: secret(),
    TOTP_ENC_KEY: secret(),

    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASS: '',
    MAIL_FROM: '',

    KIOSK_ALLOWED_IPS: '',

    COMPOSE_PROJECT_NAME: config.project,

    GATEWAY_HOST: '127.0.0.1',
    GATEWAY_PORT: config.port,

    ALLOW_MIGRATION_ROLLBACK: 'false',
  };

  const content =
    Object.entries(values)
      .map(([key, value]) => {
        return `${key}=${JSON.stringify(String(value))}`;
      })
      .join('\n') + '\n';

  writeFileSync(target, content, {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'wx',
  });

  console.log(`Created .env.${profile}`);
  console.log(`Docker project: ${config.project}`);
  console.log('Independent test credentials generated');
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Test environment generation failed');

  process.exitCode = 1;
}
