import { describe, expect, it, vi } from 'vitest';

import { buildApp } from '../../src/app.js';

import { loadEnv } from '../../src/config/env.js';

import type { OtpIssuanceService } from '../../src/auth/services/otp-issuance.service.js';

const ORIGIN = 'http://localhost:8080';

const EMAIL = 'faculty-test@xavier.ac.in';

const RESPONSE = {
  message: 'If the account is eligible, a verification code will be sent.',
} as const;

describe('Authentication application composition', () => {
  function environment() {
    return loadEnv({
      NODE_ENV: 'test',
      APP_ORIGIN: ORIGIN,
    });
  }

  it('registers OTP issuance when dependencies are supplied', async () => {
    const requestCode = vi.fn<OtpIssuanceService['requestCode']>();

    requestCode.mockResolvedValue(RESPONSE);

    const app = await buildApp(environment(), {
      staffAuthRoutes: {
        issuance: {
          requestCode,
        },
      },
    });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/request-code',
        remoteAddress: '192.0.2.10',
        headers: {
          origin: ORIGIN,
        },
        payload: {
          email: EMAIL,
        },
      });

      expect(response.statusCode).toBe(200);

      expect(response.json()).toEqual(RESPONSE);

      expect(requestCode).toHaveBeenCalledExactlyOnceWith(EMAIL, '192.0.2.10');

      expect(response.headers['cache-control']).toBe('no-store');

      expect(response.headers['set-cookie']).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it('preserves origin enforcement through application registration', async () => {
    const requestCode = vi.fn<OtpIssuanceService['requestCode']>();

    const app = await buildApp(environment(), {
      staffAuthRoutes: {
        issuance: {
          requestCode,
        },
      },
    });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/request-code',
        headers: {
          origin: 'https://untrusted.example',
        },
        payload: {
          email: EMAIL,
        },
      });

      expect(response.statusCode).toBe(403);

      expect(requestCode).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('does not register authentication without explicit dependencies', async () => {
    const app = await buildApp(environment());

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/request-code',
        headers: {
          origin: ORIGIN,
        },
        payload: {
          email: EMAIL,
        },
      });

      expect(response.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('preserves health endpoint availability', async () => {
    const requestCode = vi.fn<OtpIssuanceService['requestCode']>();

    const app = await buildApp(environment(), {
      staffAuthRoutes: {
        issuance: {
          requestCode,
        },
      },
    });

    try {
      const response = await app.inject('/api/health');

      expect(response.statusCode).toBe(200);

      expect(response.json()).toMatchObject({
        status: 'ok',
      });

      expect(requestCode).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
