import Fastify from 'fastify';

import type { FastifyInstance } from 'fastify';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { registerSecurity } from '../../src/middleware/security.js';

import { generateToken } from '../../src/auth/crypto/tokens.js';

import {
  STAFF_SESSION_COOKIE,
  TOTP_CHALLENGE_COOKIE,
  readSessionCookie,
  readChallengeCookie,
  setSessionCookie,
  setChallengeCookie,
  clearSessionCookie,
  clearChallengeCookie,
} from '../../src/auth/http/cookies.js';

describe('Staff authentication cookie transport', () => {
  let app: FastifyInstance;

  const token = generateToken();

  const challenge = generateToken();

  const expiresAt = new Date('2030-01-01T00:00:00.000Z');

  beforeEach(async () => {
    app = Fastify({ logger: false });

    await registerSecurity(app);

    app.get('/session', async (request) => ({
      present: readSessionCookie(request) !== null,
    }));

    app.get('/challenge', async (request) => ({
      present: readChallengeCookie(request) !== null,
    }));

    app.post('/set-session', async (_request, reply) => {
      setSessionCookie(reply, token, expiresAt, true);

      return { success: true };
    });

    app.post('/set-challenge', async (_request, reply) => {
      setChallengeCookie(reply, challenge, expiresAt, true);

      return { success: true };
    });

    app.post('/clear', async (_request, reply) => {
      clearSessionCookie(reply, true);

      clearChallengeCookie(reply, true);

      return { success: true };
    });

    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('accepts one canonical session credential', async () => {
    const response = await app.inject({
      url: '/session',
      headers: {
        cookie: `${STAFF_SESSION_COOKIE}=${token}`,
      },
    });

    expect(response.json()).toEqual({ present: true });
  });

  it('rejects an absent session credential', async () => {
    const response = await app.inject('/session');

    expect(response.json()).toEqual({ present: false });
  });

  it('rejects duplicate session credentials', async () => {
    const response = await app.inject({
      url: '/session',
      headers: {
        cookie: [`${STAFF_SESSION_COOKIE}=${token}`, `${STAFF_SESSION_COOKIE}=${token}`].join('; '),
      },
    });

    expect(response.json()).toEqual({ present: false });
  });

  it.each(['', 'invalid', 'a'.repeat(43), '%41'.repeat(43), `"${token}"`])(
    'rejects malformed session credential %s',
    async (value) => {
      const response = await app.inject({
        url: '/session',
        headers: {
          cookie: `${STAFF_SESSION_COOKIE}=${value}`,
        },
      });

      expect(response.json()).toEqual({ present: false });
    },
  );

  it('accepts unrelated cookies alongside the session', async () => {
    const response = await app.inject({
      url: '/session',
      headers: {
        cookie: `theme=dark; ${STAFF_SESSION_COOKIE}=${token}`,
      },
    });

    expect(response.json()).toEqual({ present: true });
  });

  it('does not interpret a challenge as a session', async () => {
    const response = await app.inject({
      url: '/session',
      headers: {
        cookie: `${TOTP_CHALLENGE_COOKIE}=${challenge}`,
      },
    });

    expect(response.json()).toEqual({ present: false });
  });

  it('does not interpret a session as a challenge', async () => {
    const response = await app.inject({
      url: '/challenge',
      headers: {
        cookie: `${STAFF_SESSION_COOKIE}=${token}`,
      },
    });

    expect(response.json()).toEqual({ present: false });
  });

  it('accepts the canonical challenge credential', async () => {
    const response = await app.inject({
      url: '/challenge',
      headers: {
        cookie: `${TOTP_CHALLENGE_COOKIE}=${challenge}`,
      },
    });

    expect(response.json()).toEqual({ present: true });
  });

  it('rejects duplicate challenge credentials', async () => {
    const response = await app.inject({
      url: '/challenge',
      headers: {
        cookie: [
          `${TOTP_CHALLENGE_COOKIE}=${challenge}`,
          `${TOTP_CHALLENGE_COOKIE}=${generateToken()}`,
        ].join('; '),
      },
    });

    expect(response.json()).toEqual({ present: false });
  });

  it('sets a secure host-only session cookie', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/set-session',
    });

    const header = String(response.headers['set-cookie']);

    expect(header).toContain(`${STAFF_SESSION_COOKIE}=${token}`);

    expect(header).toContain('Path=/api;');

    expect(header).toContain('HttpOnly');

    expect(header).toContain('Secure');

    expect(header).toContain('SameSite=Strict');

    expect(header).not.toContain('Domain=');

    expect(response.body).not.toContain(token);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('restricts the challenge cookie to authentication routes', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/set-challenge',
    });

    const header = String(response.headers['set-cookie']);

    expect(header).toContain(`${TOTP_CHALLENGE_COOKIE}=${challenge}`);

    expect(header).toContain('Path=/api/auth;');

    expect(header).toContain('HttpOnly');

    expect(header).toContain('Secure');

    expect(header).toContain('SameSite=Strict');

    expect(response.body).not.toContain(challenge);
  });

  it('clears both cookies using their original paths', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/clear',
    });

    const headers = response.headers['set-cookie'];

    expect(Array.isArray(headers)).toBe(true);

    expect(headers).toHaveLength(2);

    const combined = String(headers);

    expect(combined).toContain(`${STAFF_SESSION_COOKIE}=`);

    expect(combined).toContain(`${TOTP_CHALLENGE_COOKIE}=`);

    expect(combined).toContain('Path=/api;');

    expect(combined).toContain('Path=/api/auth;');

    expect(combined).toContain('Max-Age=0');
  });
});
