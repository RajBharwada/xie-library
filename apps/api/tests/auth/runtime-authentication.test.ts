import { describe, expect, it, vi } from 'vitest';

import { createRuntimeAuthenticationFactory } from '../../src/auth/runtime-authentication.js';

import { loadEnv } from '../../src/config/env.js';
import { loadSecurityEnv } from '../../src/config/security-env.js';
import { loadAuthPolicy } from '../../src/config/auth-policy.js';

import type { RuntimeDatabase } from '../../src/runtime-app.js';

function fixture() {
  const database = {
    query: vi.fn(),
    transaction: vi.fn(),
    initialize: vi.fn(),
    close: vi.fn(),
  };

  const mailer = {
    send: vi.fn(),
  };

  const factory = createRuntimeAuthenticationFactory({
    policy: loadAuthPolicy({}),
    security: loadSecurityEnv({
      SESSION_SECRET: '11'.repeat(32),
      OTP_HMAC_SECRET: '22'.repeat(32),
      TOTP_ENC_KEY: '33'.repeat(32),
    }),
    mailer,
    cooldownMs: 60_000,
  });

  return {
    database,
    mailer,
    compose(nodeEnv: 'development' | 'test' | 'production', origin: string) {
      return factory(
        database as unknown as RuntimeDatabase,
        loadEnv({
          NODE_ENV: nodeEnv,
          APP_ORIGIN: origin,
        }),
      );
    },
  };
}

describe('Runtime staff authentication composition', () => {
  it('constructs authentication dependencies', () => {
    const f = fixture();

    const result = f.compose('test', 'http://localhost:8080');

    expect(result.staffAuthentication.authenticate).toBeTypeOf('function');

    expect(result.staffAuthRoutes.issuance.requestCode).toBeTypeOf('function');

    expect(result.staffAuthRoutes.endpoints?.completion.verifyCode).toBeTypeOf('function');

    expect(result.staffAuthRoutes.endpoints?.completion.verifyTotp).toBeTypeOf('function');
  });

  it('does not query the database during composition', () => {
    const f = fixture();

    f.compose('test', 'http://localhost:8080');

    expect(f.database.query).not.toHaveBeenCalled();
    expect(f.database.transaction).not.toHaveBeenCalled();
  });

  it('does not send mail during composition', () => {
    const f = fixture();

    f.compose('test', 'http://localhost:8080');

    expect(f.mailer.send).not.toHaveBeenCalled();
  });

  it('shares the same session authentication service', () => {
    const result = fixture().compose('test', 'http://localhost:8080');

    expect(result.staffAuthRoutes.endpoints?.sessions).toBe(result.staffAuthentication);
  });

  it('requires secure production cookies', () => {
    const result = fixture().compose('production', 'https://library.example.com');

    expect(result.staffAuthRoutes.endpoints?.secureCookies).toBe(true);
  });

  it('uses secure cookies for HTTPS development', () => {
    const result = fixture().compose('development', 'https://localhost:8080');

    expect(result.staffAuthRoutes.endpoints?.secureCookies).toBe(true);
  });

  it('supports local HTTP integration tests', () => {
    const result = fixture().compose('test', 'http://localhost:8080');

    expect(result.staffAuthRoutes.endpoints?.secureCookies).toBe(false);
  });
});

describe('Authenticated core management integration', () => {
  it('constructs authenticated core management dependencies', () => {
    const f = fixture();

    const result = f.compose('test', 'http://localhost:8080');

    expect(result.peopleDirectory?.search).toBeTypeOf('function');

    expect(result.reporting?.visits.list).toBeTypeOf('function');

    expect(result.reporting?.analytics.summary).toBeTypeOf('function');

    expect(f.database.query).not.toHaveBeenCalled();

    expect(f.database.transaction).not.toHaveBeenCalled();

    expect(f.mailer.send).not.toHaveBeenCalled();
  });
});
