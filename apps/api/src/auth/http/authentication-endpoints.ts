import type { FastifyInstance, FastifyRequest } from 'fastify';

import { VerifyCodeRequestSchema, VerifyTotpRequestSchema } from '@xie-library/shared';

import { AppError } from '../../lib/errors.js';

import { requireStaff } from '../../middleware/authorization.js';

import { requireTrustedOrigin } from '../../middleware/request-origin.js';

import type { AuthenticationClient } from '../services/authentication-completion.service.js';

import type { AuthenticationEndpointDependencies } from './authentication-dependencies.js';

import {
  readSessionCookie,
  readChallengeCookie,
  setSessionCookie,
  setChallengeCookie,
  clearSessionCookie,
  clearChallengeCookie,
} from './cookies.js';

import {
  rejectAuthentication,
  publicVerifyCodeResponse,
  publicVerifyTotpResponse,
  publicAuthMeResponse,
  publicLogoutResponse,
} from './authentication-response.js';

function clientMetadata(request: FastifyRequest): AuthenticationClient {
  const value = request.headers['user-agent'];

  const userAgent =
    typeof value === 'string' &&
    [...value].length <= 2048 &&
    [...value].every((character) => {
      const point = character.codePointAt(0);
      return point !== undefined && point >= 32 && point !== 127;
    })
      ? value
      : null;

  return {
    ip: request.ip,
    userAgent,
  };
}

export function registerAuthenticationEndpoints(
  app: FastifyInstance,
  dependencies: AuthenticationEndpointDependencies,
  appOrigin: string,
): void {
  const validateOrigin = requireTrustedOrigin(appOrigin);

  const secure = dependencies.secureCookies;

  const mutationOptions = {
    onRequest: validateOrigin,
    bodyLimit: 4096,
    config: {
      rateLimit: {
        max: 30,
        timeWindow: '1 minute',
      },
    },
  };

  app.post<{ Body: unknown }>('/verify-code', mutationOptions, async (request, reply) => {
    const parsed = VerifyCodeRequestSchema.safeParse(request.body);

    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request data');
    }

    const result = await dependencies.completion.verifyCode(
      parsed.data.email,
      parsed.data.code,
      clientMetadata(request),
      {
        sessionToken: readSessionCookie(request),
        challengeToken: readChallengeCookie(request),
      },
    );

    const response = publicVerifyCodeResponse(result);

    if (result.status === 'rejected') {
      return rejectAuthentication();
    }

    if (result.status === 'totp_required') {
      clearSessionCookie(reply, secure);

      setChallengeCookie(reply, result.challengeToken, result.expiresAt, secure);
    } else {
      clearChallengeCookie(reply, secure);

      setSessionCookie(reply, result.sessionToken, result.expiresAt, secure);
    }

    return reply.status(200).send(response);
  });

  app.post<{ Body: unknown }>('/totp', mutationOptions, async (request, reply) => {
    const parsed = VerifyTotpRequestSchema.safeParse(request.body);

    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request data');
    }

    const challenge = readChallengeCookie(request);

    if (challenge === null) {
      return rejectAuthentication();
    }

    const result = await dependencies.completion.verifyTotp(
      challenge,
      parsed.data.code,
      clientMetadata(request),
      {
        sessionToken: readSessionCookie(request),
        challengeToken: readChallengeCookie(request),
      },
    );

    const response = publicVerifyTotpResponse(result);

    if (result.status !== 'authenticated') {
      return rejectAuthentication();
    }

    clearChallengeCookie(reply, secure);

    setSessionCookie(reply, result.sessionToken, result.expiresAt, secure);

    return reply.status(200).send(response);
  });

  app.get(
    '/me',
    {
      config: {
        staffAuthentication: true,
      },
    },
    async (request, reply) => {
      const auth = requireStaff(request);

      return reply.status(200).send(publicAuthMeResponse(auth.staff));
    },
  );

  app.post('/logout', mutationOptions, async (request, reply) => {
    await dependencies.completion.revokeBrowser({
      sessionToken: readSessionCookie(request),
      challengeToken: readChallengeCookie(request),
    });

    clearSessionCookie(reply, secure);
    clearChallengeCookie(reply, secure);

    return reply.status(200).send(publicLogoutResponse());
  });
}
