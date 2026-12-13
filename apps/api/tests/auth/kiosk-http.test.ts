import Fastify from 'fastify';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FastifyInstance } from 'fastify';

import { KioskDeviceMeResponseSchema, ApiErrorResponseSchema } from '@xie-library/shared';

import { hashToken } from '../../src/auth/crypto/tokens.js';

import type {
  KioskDeviceRecord,
  KioskDeviceRepository,
} from '../../src/auth/repositories/kiosk.repository.js';

import { registerAuthentication } from '../../src/middleware/authentication.js';

import { registerErrorHandler } from '../../src/middleware/error-handler.js';

import { requireStaff } from '../../src/middleware/authorization.js';

import { kioskRoutes } from '../../src/routes/kiosk.js';

const token = Buffer.alloc(32, 3).toString('base64url');
const replacement = Buffer.alloc(32, 4).toString('base64url');

const deviceId = '11111111-1111-4111-8111-111111111111';
const otherDeviceId = '22222222-2222-4222-8222-222222222222';

const apps: FastifyInstance[] = [];

function fixture(overrides: Partial<KioskDeviceRecord> = {}) {
  const record: KioskDeviceRecord = {
    id: deviceId,
    name: 'Synthetic kiosk',
    tokenHash: hashToken(token),
    isActive: true,
    lastSeen: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };

  const repository = {
    findById: vi.fn(async () => record),
    findByTokenHash: vi.fn(async () => record),
    touchIfActive: vi.fn(async () => true),
  } satisfies KioskDeviceRepository;

  return { record, repository };
}

async function createApp(repository?: KioskDeviceRepository) {
  const app = Fastify({ logger: false });

  apps.push(app);

  registerErrorHandler(app);

  await registerAuthentication(app, repository ? { kioskDevices: repository } : {});

  app.get('/staff-only', async (request) => {
    requireStaff(request);
    return { ok: true };
  });

  await app.register(kioskRoutes, {
    prefix: '/api/kiosk',
  });

  await app.ready();

  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function assertUnauthenticated(response: { statusCode: number; json(): unknown }) {
  expect(response.statusCode).toBe(401);

  expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe('UNAUTHENTICATED');
}

describe('kiosk HTTP authentication', () => {
  it('returns canonical authenticated identity', async () => {
    const { repository } = fixture();
    const app = await createApp(repository);

    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(KioskDeviceMeResponseSchema.parse(response.json())).toEqual({
      device: {
        deviceId,
        deviceName: 'Synthetic kiosk',
      },
    });

    expect(response.headers['cache-control']).toBe('no-store');

    expect(response.body).not.toContain(token);
    expect(response.body).not.toContain(hashToken(token));
    expect(response.body).not.toContain('tokenHash');
  });

  it('rejects missing authorization', async () => {
    const { repository } = fixture();
    const app = await createApp(repository);

    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
    });

    assertUnauthenticated(response);

    expect(repository.findByTokenHash).not.toHaveBeenCalled();
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it.each(['Basic invalid', 'Bearer invalid', `Bearer ${token}, Bearer ${token}`])(
    'rejects malformed authorization',
    async (authorization) => {
      const { repository } = fixture();
      const app = await createApp(repository);

      assertUnauthenticated(
        await app.inject({
          method: 'GET',
          url: '/api/kiosk/me',
          headers: { authorization },
        }),
      );

      expect(repository.findByTokenHash).not.toHaveBeenCalled();
    },
  );

  it('rejects inactive devices', async () => {
    const { repository } = fixture({
      isActive: false,
    });

    const app = await createApp(repository);

    assertUnauthenticated(
      await app.inject({
        method: 'GET',
        url: '/api/kiosk/me',
        headers: {
          authorization: `Bearer ${token}`,
        },
      }),
    );
  });

  it('rejects concurrent credential revocation', async () => {
    const { repository } = fixture();

    repository.touchIfActive.mockResolvedValueOnce(false);

    const app = await createApp(repository);

    assertUnauthenticated(
      await app.inject({
        method: 'GET',
        url: '/api/kiosk/me',
        headers: {
          authorization: `Bearer ${token}`,
        },
      }),
    );
  });

  it('retains identity across credential rotation', async () => {
    const { repository } = fixture({
      tokenHash: hashToken(replacement),
    });

    const app = await createApp(repository);

    assertUnauthenticated(
      await app.inject({
        method: 'GET',
        url: '/api/kiosk/me',
        headers: {
          authorization: `Bearer ${token}`,
        },
      }),
    );

    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${replacement}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual({
      device: {
        deviceId,
        deviceName: 'Synthetic kiosk',
      },
    });
  });

  it('ignores caller-supplied device identity', async () => {
    const { repository } = fixture();
    const app = await createApp(repository);

    const response = await app.inject({
      method: 'GET',
      url: `/api/kiosk/me?deviceId=${otherDeviceId}`,
      headers: {
        authorization: `Bearer ${token}`,
        'x-device-id': otherDeviceId,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual({
      device: {
        deviceId,
        deviceName: 'Synthetic kiosk',
      },
    });
  });

  it('distinguishes separately provisioned devices', async () => {
    const { repository } = fixture({
      id: otherDeviceId,
      tokenHash: hashToken(replacement),
    });

    const app = await createApp(repository);

    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${replacement}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual({
      device: {
        deviceId: otherDeviceId,
        deviceName: 'Synthetic kiosk',
      },
    });
  });

  it('does not grant kiosk principals staff access', async () => {
    const { repository } = fixture();
    const app = await createApp(repository);

    const response = await app.inject({
      method: 'GET',
      url: '/staff-only',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('FORBIDDEN');
  });

  it('fails closed without a configured repository', async () => {
    const app = await createApp();

    assertUnauthenticated(
      await app.inject({
        method: 'GET',
        url: '/api/kiosk/me',
        headers: {
          authorization: `Bearer ${token}`,
        },
      }),
    );
  });

  it('sanitizes repository infrastructure errors', async () => {
    const { repository } = fixture();

    repository.findByTokenHash.mockRejectedValueOnce(new Error(`Synthetic failure: ${token}`));

    const app = await createApp(repository);

    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(500);

    expect(response.json().error.code).toBe('INTERNAL_SERVER_ERROR');

    expect(response.body).not.toContain(token);
    expect(response.body).not.toContain('Synthetic failure');
  });

  it('does not carry authentication across requests', async () => {
    const { repository } = fixture();
    const app = await createApp(repository);

    const authenticated = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(authenticated.statusCode).toBe(200);

    assertUnauthenticated(
      await app.inject({
        method: 'GET',
        url: '/api/kiosk/me',
      }),
    );
  });
});
