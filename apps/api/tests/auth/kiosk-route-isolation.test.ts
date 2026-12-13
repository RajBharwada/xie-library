import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FastifyInstance } from 'fastify';

import { buildApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { hashToken } from '../../src/auth/crypto/tokens.js';

import type {
  KioskDeviceRecord,
  KioskDeviceRepository,
} from '../../src/auth/repositories/kiosk.repository.js';

const token = Buffer.alloc(32, 9).toString('base64url');
const invalidToken = Buffer.alloc(32, 8).toString('base64url');

const deviceId = '11111111-1111-4111-8111-111111111111';

const record: KioskDeviceRecord = {
  id: deviceId,
  name: 'Synthetic Isolation Kiosk',
  tokenHash: hashToken(token),
  isActive: true,
  lastSeen: null,
  createdAt: new Date('2025-01-01T00:00:00.000Z'),
};

describe('Production kiosk authentication route isolation', () => {
  let app: FastifyInstance;

  const findById = vi.fn<KioskDeviceRepository['findById']>();

  const findByTokenHash = vi.fn<KioskDeviceRepository['findByTokenHash']>();

  const touchIfActive = vi.fn<KioskDeviceRepository['touchIfActive']>();

  beforeEach(async () => {
    vi.resetAllMocks();

    findById.mockResolvedValue(record);

    findByTokenHash.mockImplementation(async (hash) => {
      return hash === record.tokenHash ? record : null;
    });

    touchIfActive.mockResolvedValue(true);

    app = await buildApp(loadEnv({ NODE_ENV: 'test' }), {
      kioskDevices: {
        findById,
        findByTokenHash,
        touchIfActive,
      },
    });
  });

  afterEach(async () => {
    await app.close();
  });

  function expectNoRepositoryAccess() {
    expect(findById).not.toHaveBeenCalled();
    expect(findByTokenHash).not.toHaveBeenCalled();
    expect(touchIfActive).not.toHaveBeenCalled();
  }

  it.each([
    '/api/health',
    '/api/unknown',
    '/api/kiosk/unknown',
    '/api/kiosk-other/me',
    '/api/auth/me',
  ])('does not authenticate kiosk credentials on %s', async (url) => {
    const response = await app.inject({
      method: 'GET',
      url,
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(url === '/api/health' ? 200 : 404);

    expectNoRepositoryAccess();
  });

  it('does not authenticate on an unsupported kiosk method', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(404);
    expectNoRepositoryAccess();
  });

  it('does not authenticate on a public request with malformed credentials', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: {
        authorization: 'malformed-credential',
      },
    });

    expect(response.statusCode).toBe(200);
    expectNoRepositoryAccess();
  });

  it('keeps health available when kiosk credential storage fails', async () => {
    findByTokenHash.mockRejectedValue(new Error('SYNTHETIC_REPOSITORY_FAILURE'));

    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);
    expectNoRepositoryAccess();
  });

  it('authenticates the explicitly registered kiosk endpoint', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual({
      device: {
        deviceId,
        deviceName: record.name,
      },
    });

    expect(findByTokenHash).toHaveBeenCalledExactlyOnceWith(hashToken(token));

    expect(touchIfActive).toHaveBeenCalledTimes(1);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).not.toContain(token);
    expect(response.body).not.toContain(record.tokenHash);
  });

  it('rejects missing kiosk credentials without database access', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
    });

    expect(response.statusCode).toBe(401);
    expectNoRepositoryAccess();
  });

  it('rejects an unknown kiosk token without updating activity', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${invalidToken}`,
      },
    });

    expect(response.statusCode).toBe(401);
    expect(findByTokenHash).toHaveBeenCalledTimes(1);
    expect(touchIfActive).not.toHaveBeenCalled();
  });

  it('does not carry kiosk identity into subsequent requests', async () => {
    const authenticated = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(authenticated.statusCode).toBe(200);

    vi.clearAllMocks();

    const health = await app.inject({
      method: 'GET',
      url: '/api/health',
    });

    const anonymous = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
    });

    expect(health.statusCode).toBe(200);
    expect(anonymous.statusCode).toBe(401);
    expectNoRepositoryAccess();
  });
});
