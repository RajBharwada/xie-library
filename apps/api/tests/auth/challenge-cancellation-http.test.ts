import { registerSecurity } from '../../src/middleware/security.js';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';

import { generateToken } from '../../src/auth/crypto/tokens.js';

import { registerAuthenticationEndpoints } from '../../src/auth/http/authentication-endpoints.js';

import type { AuthenticationEndpointDependencies } from '../../src/auth/http/authentication-dependencies.js';

const origin = 'http://localhost:8080';

const staff = {
  id: '00000000-0000-4000-8000-000000000501',
  xieId: 'TEST-AUTH-001',
  fullName: 'Synthetic Faculty',
  email: 'test@xavier.ac.in',
  role: 'faculty' as const,
};

async function setup() {
  const app = Fastify({ logger: false });

  const cancelChallenge = vi.fn().mockResolvedValue(undefined);
  const revokeBrowser = vi.fn().mockResolvedValue(undefined);
  const logout = vi.fn().mockResolvedValue(undefined);

  const verifyCode = vi.fn().mockResolvedValue({
    status: 'authenticated',
    staff,
    sessionToken: generateToken(),
    expiresAt: new Date(Date.now() + 60_000),
  });

  const verifyTotp = vi.fn().mockResolvedValue({
    status: 'rejected',
  });

  const dependencies: AuthenticationEndpointDependencies = {
    completion: {
      verifyCode,
      verifyTotp,
      cancelChallenge,
      revokeBrowser,
    },
    sessions: {
      authenticate: vi.fn().mockResolvedValue(null),
      logout,
    },
    secureCookies: false,
  };

  await registerSecurity(app);

  registerAuthenticationEndpoints(app, dependencies, origin);

  await app.ready();

  return {
    app,
    cancelChallenge,
    revokeBrowser,
    logout,
    verifyCode,
  };
}

describe('HTTP authentication challenge cancellation', () => {
  it('revokes the supplied challenge on logout', async () => {
    const { app, cancelChallenge, revokeBrowser, logout } = await setup();

    const challenge = generateToken();

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/logout',
        headers: {
          origin,
          cookie: `xie_totp_challenge=${challenge}`,
        },
      });

      expect(response.statusCode).toBe(200);

      expect(revokeBrowser).toHaveBeenCalledExactlyOnceWith({
        sessionToken: null,
        challengeToken: challenge,
      });

      expect(cancelChallenge).not.toHaveBeenCalled();
      expect(logout).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('revokes both supplied credentials on logout', async () => {
    const { app, cancelChallenge, revokeBrowser, logout } = await setup();

    const challenge = generateToken();
    const session = generateToken();

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/logout',
        headers: {
          origin,
          cookie: `xie_totp_challenge=${challenge}; ` + `xie_session=${session}`,
        },
      });

      expect(response.statusCode).toBe(200);

      expect(revokeBrowser).toHaveBeenCalledExactlyOnceWith({
        sessionToken: session,
        challengeToken: challenge,
      });

      expect(cancelChallenge).not.toHaveBeenCalled();
      expect(logout).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('does not report logout success when cancellation fails', async () => {
    const { app, revokeBrowser } = await setup();

    revokeBrowser.mockRejectedValueOnce(new Error('Synthetic cancellation failure'));

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/logout',
        headers: {
          origin,
          cookie: `xie_totp_challenge=${generateToken()}`,
        },
      });

      expect(response.statusCode).toBe(500);
      expect(response.headers['set-cookie']).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it('does not cancel challenges from an untrusted origin', async () => {
    const { app, cancelChallenge, revokeBrowser } = await setup();

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/logout',
        headers: {
          origin: 'https://untrusted.example',
          cookie: `xie_totp_challenge=${generateToken()}`,
        },
      });

      expect(response.statusCode).toBe(403);
      expect(cancelChallenge).not.toHaveBeenCalled();
      expect(revokeBrowser).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('forwards the previous challenge into atomic OTP completion', async () => {
    const { app, cancelChallenge, revokeBrowser, verifyCode } = await setup();

    const challenge = generateToken();

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/verify-code',
        headers: {
          origin,
          cookie: `xie_totp_challenge=${challenge}`,
        },
        payload: {
          email: staff.email,
          code: '123456',
        },
      });

      expect(response.statusCode).toBe(200);

      expect(verifyCode).toHaveBeenCalledWith(staff.email, '123456', expect.any(Object), {
        sessionToken: null,
        challengeToken: challenge,
      });

      expect(cancelChallenge).not.toHaveBeenCalled();
      expect(revokeBrowser).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('preserves the previous challenge when OTP verification fails', async () => {
    const { app, cancelChallenge, revokeBrowser, verifyCode } = await setup();

    verifyCode.mockResolvedValueOnce({
      status: 'rejected',
    });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/verify-code',
        headers: {
          origin,
          cookie: `xie_totp_challenge=${generateToken()}`,
        },
        payload: {
          email: staff.email,
          code: '123456',
        },
      });

      expect(response.statusCode).toBe(401);
      expect(cancelChallenge).not.toHaveBeenCalled();
      expect(revokeBrowser).not.toHaveBeenCalled();
      expect(response.headers['set-cookie']).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it('preserves the newly issued challenge', async () => {
    const { app, cancelChallenge, revokeBrowser, verifyCode } = await setup();

    const challenge = generateToken();

    verifyCode.mockResolvedValueOnce({
      status: 'totp_required',
      challengeToken: challenge,
      expiresAt: new Date(Date.now() + 60_000),
    });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/verify-code',
        headers: {
          origin,
          cookie: `xie_totp_challenge=${challenge}`,
        },
        payload: {
          email: staff.email,
          code: '123456',
        },
      });

      expect(response.statusCode).toBe(200);
      expect(cancelChallenge).not.toHaveBeenCalled();
      expect(revokeBrowser).not.toHaveBeenCalled();

      expect(response.cookies.find((cookie) => cookie.name === 'xie_totp_challenge')?.value).toBe(
        challenge,
      );
    } finally {
      await app.close();
    }
  });
});
