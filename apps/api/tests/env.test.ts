import { describe, expect, it } from 'vitest';

import { loadEnv } from '../src/config/env.js';

describe('Environment configuration', () => {
  it('loads default configuration', () => {
    const env = loadEnv({});

    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(3000);
    expect(env.API_HOST).toBe('127.0.0.1');
    expect(env.TZ).toBe('Asia/Kolkata');
  });

  it('accepts valid custom configuration', () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      API_PORT: '4000',
      API_HOST: '0.0.0.0',
      LOG_LEVEL: 'warn',
    });

    expect(env.NODE_ENV).toBe('production');
    expect(env.API_PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe('warn');
  });

  it('rejects an invalid port', () => {
    expect(() =>
      loadEnv({
        API_PORT: '99999',
      }),
    ).toThrow('API_PORT');
  });

  it('rejects an invalid environment mode', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'invalid',
      }),
    ).toThrow('NODE_ENV');
  });

  it('rejects an invalid application origin', () => {
    expect(() =>
      loadEnv({
        APP_ORIGIN: 'invalid-url',
      }),
    ).toThrow('APP_ORIGIN');
  });

  it('rejects an invalid log level', () => {
    expect(() =>
      loadEnv({
        LOG_LEVEL: 'invalid',
      }),
    ).toThrow('LOG_LEVEL');
  });
});
