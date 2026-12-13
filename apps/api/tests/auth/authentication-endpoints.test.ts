import Fastify from 'fastify';

import type { FastifyInstance } from 'fastify';

import type { StaffProfile } from '@xie-library/shared';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerSecurity } from '../../src/middleware/security.js';

import { registerAuthentication } from '../../src/middleware/authentication.js';

import { registerErrorHandler } from '../../src/middleware/error-handler.js';

import { authRoutes } from '../../src/routes/auth.js';

import { generateToken, hashToken } from '../../src/auth/crypto/tokens.js';

import type { AuthenticationEndpointDependencies } from '../../src/auth/http/authentication-dependencies.js';

const origin = 'https://library.example.test';

const staff: StaffProfile = {
  id: '12345678-1234-4234-8234-123456789abc',
  xieId: 'TEST-FACULTY-001',
  fullName: 'Test Faculty',
  email: 'faculty@xavier.ac.in',
  role: 'faculty',
};

const admin: StaffProfile = {
  ...staff,
  role: 'admin',
};

const session = generateToken();
const challenge = generateToken();
const previous = generateToken();

const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

const verifyCode = vi.fn<AuthenticationEndpointDependencies['completion']['verifyCode']>();

const verifyTotp = vi.fn<AuthenticationEndpointDependencies['completion']['verifyTotp']>();

const authenticate = vi.fn<AuthenticationEndpointDependencies['sessions']['authenticate']>();

const logout = vi.fn<AuthenticationEndpointDependencies['sessions']['logout']>();

const revokeBrowser = vi.fn<AuthenticationEndpointDependencies['completion']['revokeBrowser']>();

describe('Staff authentication HTTP endpoints', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    vi.resetAllMocks();

    verifyCode.mockResolvedValue({
      status: 'authenticated',
      staff,
      sessionToken: session,
      expiresAt,
    });

    verifyTotp.mockResolvedValue({
      status: 'authenticated',
      staff: admin,
      sessionToken: session,
      expiresAt,
    });

    authenticate.mockImplementation(async (token) =>
      token === session
        ? {
            staff,
            sessionIdHash: hashToken(session),
          }
        : null,
    );

    logout.mockResolvedValue(undefined);
    revokeBrowser.mockResolvedValue(undefined);

    app = Fastify({
      trustProxy: false,
    });

    registerErrorHandler(app);

    await registerSecurity(app);

    await registerAuthentication(
      app,
      {
        staffAuthentication: { authenticate },
      },
      'route',
    );

    await app.register(authRoutes, {
      prefix: '/api/auth',
      appOrigin: origin,
      issuance: {
        async requestCode() {
          return {
            message: 'If the account is eligible, a verification code will be sent.',
          };
        },
      },
      endpoints: {
        completion: {
          verifyCode,
          verifyTotp,
          cancelChallenge: vi.fn().mockResolvedValue(undefined),
          revokeBrowser,
        },
        sessions: {
          authenticate,
          logout,
        },
        secureCookies: true,
      },
    });

    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  function submit(path: string, payload: object, cookie?: string) {
    return app.inject({
      method: 'POST',
      url: `/api/auth/${path}`,
      headers: {
        origin,
        ...(cookie === undefined ? {} : { cookie }),
      },
      payload,
    });
  }

  it('authenticates faculty without exposing the token in JSON', async () => {
    const response = await submit('verify-code', {
      email: staff.email,
      code: '123456',
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual({
      status: 'authenticated',
      staff,
    });

    expect(response.body).not.toContain(session);

    expect(response.headers['cache-control']).toBe('no-store');

    const cookie = response.cookies.find((item) => item.name === 'xie_session');

    expect(cookie?.value).toBe(session);
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.secure).toBe(true);
    expect(cookie?.path).toBe('/api');
  });

  it('issues a challenge instead of a privileged session', async () => {
    verifyCode.mockResolvedValue({
      status: 'totp_required',
      challengeToken: challenge,
      expiresAt,
    });

    const response = await submit('verify-code', {
      email: admin.email,
      code: '123456',
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual({
      status: 'totp_required',
    });

    expect(response.body).not.toContain(challenge);

    expect(response.cookies.find((item) => item.name === 'xie_totp_challenge')?.value).toBe(
      challenge,
    );

    expect(response.cookies.find((item) => item.name === 'xie_session')?.value).toBe('');
  });

  it('rejects invalid OTP authentication', async () => {
    verifyCode.mockResolvedValue({
      status: 'rejected',
    });

    const response = await submit('verify-code', {
      email: staff.email,
      code: '123456',
    });

    expect(response.statusCode).toBe(401);
    expect(response.cookies).toHaveLength(0);
  });

  it('rejects malformed OTP request bodies', async () => {
    const response = await submit('verify-code', {
      email: staff.email,
      code: 'invalid',
    });

    expect(response.statusCode).toBe(400);
    expect(verifyCode).not.toHaveBeenCalled();
  });

  it('requires a challenge credential for TOTP', async () => {
    const response = await submit('totp', {
      code: '123456',
    });

    expect(response.statusCode).toBe(401);
    expect(verifyTotp).not.toHaveBeenCalled();
  });

  it('completes privileged authentication', async () => {
    const response = await submit('totp', { code: '123456' }, `xie_totp_challenge=${challenge}`);

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual({
      status: 'authenticated',
      staff: admin,
    });

    expect(response.body).not.toContain(session);

    expect(response.cookies.find((item) => item.name === 'xie_session')?.value).toBe(session);

    expect(response.cookies.find((item) => item.name === 'xie_totp_challenge')?.value).toBe('');
  });

  it('rejects unsuccessful TOTP without issuing a session', async () => {
    verifyTotp.mockResolvedValue({
      status: 'rejected',
    });

    const response = await submit('totp', { code: '123456' }, `xie_totp_challenge=${challenge}`);

    expect(response.statusCode).toBe(401);
    expect(response.cookies).toHaveLength(0);
  });

  it('returns the authenticated staff profile', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {
        cookie: `xie_session=${session}`,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ staff });
    expect(response.body).not.toContain(session);
  });

  it('rejects anonymous staff identity requests', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
    });

    expect(response.statusCode).toBe(401);
  });

  it('does not treat a challenge as a staff session', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: {
        cookie: `xie_totp_challenge=${challenge}`,
      },
    });

    expect(response.statusCode).toBe(401);
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('forwards a previous session into atomic replacement', async () => {
    const response = await submit(
      'verify-code',
      {
        email: staff.email,
        code: '123456',
      },
      `xie_session=${previous}`,
    );

    expect(response.statusCode).toBe(200);
    expect(verifyCode).toHaveBeenCalledWith(staff.email, '123456', expect.any(Object), {
      sessionToken: previous,
      challengeToken: null,
    });

    expect(logout).not.toHaveBeenCalled();
    expect(revokeBrowser).not.toHaveBeenCalled();
  });

  it('revokes the session during logout', async () => {
    const response = await submit('logout', {}, `xie_session=${session}`);

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual({
      status: 'logged_out',
    });

    expect(revokeBrowser).toHaveBeenCalledExactlyOnceWith({
      sessionToken: session,
      challengeToken: null,
    });

    expect(logout).not.toHaveBeenCalled();

    expect(response.cookies.find((item) => item.name === 'xie_session')?.value).toBe('');
  });

  it('does not report successful logout if revocation fails', async () => {
    revokeBrowser.mockRejectedValue(new Error('Database unavailable'));

    const response = await submit('logout', {}, `xie_session=${session}`);

    expect(response.statusCode).toBeGreaterThanOrEqual(500);
    expect(response.cookies).toHaveLength(0);
  });

  it('rejects cross-origin authentication mutations', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/verify-code',
      headers: {
        origin: 'https://untrusted.example.test',
      },
      payload: {
        email: staff.email,
        code: '123456',
      },
    });

    expect(response.statusCode).toBe(403);
    expect(verifyCode).not.toHaveBeenCalled();
  });
});
