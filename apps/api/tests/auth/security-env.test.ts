import { describe, expect, it } from 'vitest';

import { loadSecurityEnv } from '../../src/config/security-env.js';

const validEnv = {
  SESSION_SECRET: 'a'.repeat(64),
  OTP_HMAC_SECRET: 'b'.repeat(64),
  TOTP_ENC_KEY: 'c'.repeat(64),
};

describe('loadSecurityEnv', () => {
  it('accepts valid independent secrets', () => {
    expect(loadSecurityEnv(validEnv)).toEqual(validEnv);
  });

  it('rejects missing secrets', () => {
    expect(() => loadSecurityEnv({})).toThrow();
  });

  it('rejects short secrets', () => {
    expect(() =>
      loadSecurityEnv({
        ...validEnv,
        SESSION_SECRET: 'short',
      }),
    ).toThrow();
  });

  it('rejects non-hexadecimal secrets', () => {
    expect(() =>
      loadSecurityEnv({
        ...validEnv,
        SESSION_SECRET: 'z'.repeat(64),
      }),
    ).toThrow();
  });

  it('rejects reused secrets', () => {
    expect(() =>
      loadSecurityEnv({
        ...validEnv,
        OTP_HMAC_SECRET: validEnv.SESSION_SECRET,
      }),
    ).toThrow();
  });

  it('rejects equivalent secrets with different casing', () => {
    expect(() =>
      loadSecurityEnv({
        ...validEnv,
        OTP_HMAC_SECRET: 'A'.repeat(64),
      }),
    ).toThrow();
  });

  it('does not expose invalid secret values', () => {
    const secret = 'sensitive-test-value';

    expect(() =>
      loadSecurityEnv({
        ...validEnv,
        SESSION_SECRET: secret,
      }),
    ).toThrow('Invalid security environment configuration: SESSION_SECRET');
  });
});
