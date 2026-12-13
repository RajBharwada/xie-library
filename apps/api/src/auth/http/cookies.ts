import type { FastifyReply, FastifyRequest } from 'fastify';

import { isValidToken } from '../crypto/tokens.js';

export const STAFF_SESSION_COOKIE = 'xie_session';

export const TOTP_CHALLENGE_COOKIE = 'xie_totp_challenge';

const SESSION_PATH = '/api';

const CHALLENGE_PATH = '/api/auth';

function cookieOptions(path: string, secure: boolean) {
  return {
    path,
    secure,
    httpOnly: true,
    sameSite: 'strict' as const,
  };
}

function readCredential(request: FastifyRequest, name: string): string | null {
  const headers: string[] = [];

  const raw = request.raw.rawHeaders;

  for (let index = 0; index < raw.length; index += 2) {
    if (raw[index]?.toLowerCase() === 'cookie') {
      headers.push(raw[index + 1] ?? '');
    }
  }

  const values: string[] = [];

  for (const header of headers) {
    for (const segment of header.split(';')) {
      const separator = segment.indexOf('=');

      if (separator < 0) {
        continue;
      }

      const key = segment.slice(0, separator).trim();

      if (key === name) {
        values.push(segment.slice(separator + 1).trim());
      }
    }
  }

  // Reject ambiguous duplicate credentials rather than
  // accepting whichever value the cookie parser selected.
  if (values.length !== 1) {
    return null;
  }

  const token = values[0];

  if (typeof token !== 'string' || !isValidToken(token)) {
    return null;
  }

  return token;
}

export function readSessionCookie(request: FastifyRequest): string | null {
  return readCredential(request, STAFF_SESSION_COOKIE);
}

export function readChallengeCookie(request: FastifyRequest): string | null {
  return readCredential(request, TOTP_CHALLENGE_COOKIE);
}

function validateCredential(token: string, expiresAt: Date): void {
  if (
    !isValidToken(token) ||
    !(expiresAt instanceof Date) ||
    !Number.isFinite(expiresAt.getTime())
  ) {
    throw new Error('Invalid authentication cookie credential');
  }
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  expiresAt: Date,
  secure: boolean,
): void {
  validateCredential(token, expiresAt);

  reply.setCookie(STAFF_SESSION_COOKIE, token, {
    ...cookieOptions(SESSION_PATH, secure),
    expires: expiresAt,
  });
}

export function setChallengeCookie(
  reply: FastifyReply,
  token: string,
  expiresAt: Date,
  secure: boolean,
): void {
  validateCredential(token, expiresAt);

  reply.setCookie(TOTP_CHALLENGE_COOKIE, token, {
    ...cookieOptions(CHALLENGE_PATH, secure),
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, secure: boolean): void {
  reply.clearCookie(STAFF_SESSION_COOKIE, cookieOptions(SESSION_PATH, secure));
}

export function clearChallengeCookie(reply: FastifyReply, secure: boolean): void {
  reply.clearCookie(TOTP_CHALLENGE_COOKIE, cookieOptions(CHALLENGE_PATH, secure));
}
