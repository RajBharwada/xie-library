import { describe, expect, it } from 'vitest';

import { loadMailConfig } from '../../src/config/mail-env.js';

const validEnv = {
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_USER: 'test@example.com',
  SMTP_PASS: 'synthetic-test-password',
  MAIL_FROM: 'test@example.com',
};

describe('loadMailConfig', () => {
  it('loads valid SMTP configuration', () => {
    const config = loadMailConfig(validEnv);

    expect(config.host).toBe('smtp.example.com');
    expect(config.port).toBe(587);
    expect(config.user).toBe('test@example.com');
    expect(config.from).toBe('test@example.com');
  });

  it('requires STARTTLS on port 587', () => {
    const config = loadMailConfig(validEnv);

    expect(config.secure).toBe(false);
    expect(config.requireTLS).toBe(true);
  });

  it('uses implicit TLS on port 465', () => {
    const config = loadMailConfig({
      ...validEnv,
      SMTP_PORT: '465',
    });

    expect(config.secure).toBe(true);
    expect(config.requireTLS).toBe(false);
  });

  it('defaults to port 587', () => {
    const config = loadMailConfig({
      ...validEnv,
      SMTP_PORT: undefined,
    });

    expect(config.port).toBe(587);
  });

  it.each(['25', '2525', '80', '0', '-1', '65536', 'invalid', ''])(
    'rejects unsupported SMTP port %s',
    (port) => {
      expect(() =>
        loadMailConfig({
          ...validEnv,
          SMTP_PORT: port,
        }),
      ).toThrow('Invalid SMTP configuration');
    },
  );

  it.each(['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'] as const)(
    'rejects missing required field %s',
    (field) => {
      expect(() =>
        loadMailConfig({
          ...validEnv,
          [field]: undefined,
        }),
      ).toThrow(field);
    },
  );

  it('rejects an invalid sender email', () => {
    expect(() =>
      loadMailConfig({
        ...validEnv,
        MAIL_FROM: 'invalid-email',
      }),
    ).toThrow('MAIL_FROM');
  });

  it('rejects an empty SMTP password', () => {
    expect(() =>
      loadMailConfig({
        ...validEnv,
        SMTP_PASS: '',
      }),
    ).toThrow('SMTP_PASS');
  });

  it('preserves the SMTP password exactly', () => {
    const password = ' synthetic-password ';

    const config = loadMailConfig({
      ...validEnv,
      SMTP_PASS: password,
    });

    expect(config.password).toBe(password);
  });

  it('does not expose credentials in errors', () => {
    const password = 'synthetic-sensitive-password';

    expect(() =>
      loadMailConfig({
        ...validEnv,
        SMTP_PASS: password,
        SMTP_PORT: 'invalid',
      }),
    ).toThrow(/^Invalid SMTP configuration: SMTP_PORT$/);
  });

  it('returns an immutable configuration object', () => {
    expect(Object.isFrozen(loadMailConfig(validEnv))).toBe(true);
  });
});
