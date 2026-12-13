import { describe, expect, it } from 'vitest';

import { loadEnv } from '../../src/config/env.js';

import { configureStartupAuthentication } from '../../src/auth/startup-authentication.js';

const validConfiguration: NodeJS.ProcessEnv = {
  STAFF_AUTH_ENABLED: 'true',
  SESSION_SECRET: '1'.repeat(64),
  OTP_HMAC_SECRET: '2'.repeat(64),
  TOTP_ENC_KEY: '3'.repeat(64),
  SMTP_HOST: 'smtp.example.invalid',
  SMTP_PORT: '587',
  SMTP_USER: 'test@example.invalid',
  SMTP_PASS: 'synthetic-test-password',
  MAIL_FROM: 'test@example.invalid',
};

const development = loadEnv({
  NODE_ENV: 'development',
});

const production = loadEnv({
  NODE_ENV: 'production',
  APP_ORIGIN: 'https://library.example.invalid',
});

describe('Staff authentication startup configuration', () => {
  it('preserves existing runtime behavior by default', () => {
    const startup = configureStartupAuthentication(development, {});

    expect(startup.dependencies).toEqual({});

    expect(() => startup.close()).not.toThrow();
  });

  it('does not require credentials when explicitly disabled', () => {
    const startup = configureStartupAuthentication(development, {
      STAFF_AUTH_ENABLED: 'false',
    });

    expect(startup.dependencies.authenticationFactory).toBeUndefined();

    startup.close();
  });

  it.each(['TRUE', 'False', '1', 'yes', ''])('rejects invalid enablement value %s', (value) => {
    expect(() =>
      configureStartupAuthentication(development, {
        STAFF_AUTH_ENABLED: value,
      }),
    ).toThrow('Invalid STAFF_AUTH_ENABLED configuration');
  });

  it('requires security configuration when enabled', () => {
    expect(() =>
      configureStartupAuthentication(development, {
        STAFF_AUTH_ENABLED: 'true',
      }),
    ).toThrow('Invalid security environment configuration');
  });

  it('rejects reused cryptographic secrets', () => {
    expect(() =>
      configureStartupAuthentication(development, {
        ...validConfiguration,
        OTP_HMAC_SECRET: validConfiguration.SESSION_SECRET,
      }),
    ).toThrow('Invalid security environment configuration');
  });

  it('requires SMTP configuration when enabled', () => {
    expect(() =>
      configureStartupAuthentication(development, {
        ...validConfiguration,
        SMTP_HOST: '',
      }),
    ).toThrow('Invalid SMTP configuration');
  });

  it('rejects unsupported SMTP ports', () => {
    expect(() =>
      configureStartupAuthentication(development, {
        ...validConfiguration,
        SMTP_PORT: '25',
      }),
    ).toThrow('Invalid SMTP configuration');
  });

  it('rejects invalid authentication policy', () => {
    expect(() =>
      configureStartupAuthentication(development, {
        ...validConfiguration,
        ALLOWED_STAFF_DOMAINS: 'example.invalid',
      }),
    ).toThrow('Invalid authentication policy configuration');
  });

  it('constructs the authentication factory in development', () => {
    const startup = configureStartupAuthentication(development, validConfiguration);

    try {
      expect(startup.dependencies.authenticationFactory).toBeTypeOf('function');
    } finally {
      startup.close();
    }
  });

  it('requires HTTPS when enabled in production', () => {
    const insecure = loadEnv({
      NODE_ENV: 'production',
      APP_ORIGIN: 'http://library.example.invalid',
    });

    expect(() => configureStartupAuthentication(insecure, validConfiguration)).toThrow(
      'Production staff authentication requires HTTPS',
    );
  });

  it('constructs the authentication factory with production HTTPS', () => {
    const startup = configureStartupAuthentication(production, validConfiguration);

    try {
      expect(startup.dependencies.authenticationFactory).toBeTypeOf('function');
    } finally {
      startup.close();
    }
  });

  it('supports repeated cleanup safely', () => {
    const startup = configureStartupAuthentication(development, validConfiguration);

    expect(() => {
      startup.close();
      startup.close();
      startup.close();
    }).not.toThrow();
  });
});
