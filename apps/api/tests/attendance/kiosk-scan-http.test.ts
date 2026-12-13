import {
  ApiErrorResponseSchema,
  KioskScanExchangeSchema,
  type KioskScanResponse,
} from '@xie-library/shared';

import Fastify from 'fastify';

import { describe, expect, it, vi } from 'vitest';

import { hashToken } from '../../src/auth/crypto/tokens.js';

import type { KioskDeviceRepository } from '../../src/auth/repositories/kiosk.repository.js';

import { registerAuthentication } from '../../src/middleware/authentication.js';

import { registerErrorHandler } from '../../src/middleware/error-handler.js';

import { kioskRoutes } from '../../src/routes/kiosk.js';

import type { AttendanceHttpProcessor } from '../../src/attendance/http-processing.js';

import type { ScanProcessingResult } from '../../src/attendance/scan-processing.service.js';

import { DatabaseError } from '../../src/lib/database/errors.js';

import { AttendancePolicyUnavailableError } from '../../src/attendance/policy.js';

const deviceId = '10000000-0000-4000-8000-000000000001';

const token = Buffer.alloc(32, 7).toString('base64url');

const tokenHash = hashToken(token);

const authorization = `Bearer ${token}`;

const scan = {
  scanId: '20000000-0000-4000-8000-000000000001',
  barcode: 'XIE12345',
  scannedAt: '2026-12-13T07:00:00.123456Z',
};

async function createApp(attendanceProcessor?: AttendanceHttpProcessor, isActive = true) {
  const device = {
    id: deviceId,
    name: 'Integration kiosk',
    tokenHash,
    isActive,
    lastSeen: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  };

  const repository: KioskDeviceRepository = {
    async findById(id) {
      return id === deviceId ? device : null;
    },

    async findByTokenHash(hash) {
      return hash === tokenHash ? device : null;
    },

    async touchIfActive(id, hash) {
      return id === deviceId && hash === tokenHash && isActive;
    },
  };

  const app = Fastify({ logger: false });

  try {
    registerErrorHandler(app);

    await registerAuthentication(app, { kioskDevices: repository }, 'route');

    await app.register(kioskRoutes, {
      prefix: '/api/kiosk',
      ...(attendanceProcessor === undefined ? {} : { attendanceProcessor }),
    });

    await app.ready();

    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}

describe('authenticated kiosk scan HTTP route', () => {
  it('rejects missing credentials before processing', async () => {
    const process = vi.fn();
    const app = await createApp({ process });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        payload: scan,
      });

      expect(response.statusCode).toBe(401);
      expect(process).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it.each(['Bearer invalid', `Bearer ${Buffer.alloc(32, 8).toString('base64url')}`])(
    'rejects invalid credentials',
    async (header) => {
      const process = vi.fn();
      const app = await createApp({ process });

      try {
        const response = await app.inject({
          method: 'POST',
          url: '/api/kiosk/scan',
          headers: { authorization: header },
          payload: scan,
        });

        expect(response.statusCode).toBe(401);
        expect(process).not.toHaveBeenCalled();
      } finally {
        await app.close();
      }
    },
  );

  it('rejects inactive devices', async () => {
    const process = vi.fn();
    const app = await createApp({ process }, false);

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      expect(response.statusCode).toBe(401);
      expect(process).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('rejects client-supplied device identity', async () => {
    const process = vi.fn();
    const app = await createApp({ process });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: {
          ...scan,
          deviceId,
        },
      });

      expect(response.statusCode).toBe(400);
      expect(process).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('maps idempotency conflicts without exposing credentials', async () => {
    const process = vi.fn(async (): Promise<ScanProcessingResult> => ({
      kind: 'conflict',
    }));

    const app = await createApp({ process });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      expect(response.statusCode).toBe(409);

      expect(response.json()).toMatchObject({
        error: {
          code: 'IDEMPOTENCY_CONFLICT',
        },
      });

      expect(response.headers['cache-control']).toBe('no-store');

      expect(response.body).not.toContain(token);
      expect(response.body).not.toContain(tokenHash);

      expect(process).toHaveBeenCalledTimes(1);

      expect(process).toHaveBeenCalledWith(
        expect.objectContaining({
          deviceId,
          credentialHash: tokenHash,
          request: scan,
          receivedAt: expect.any(String),
        }),
      );
    } finally {
      await app.close();
    }
  });

  it('rejects a credential invalidated before transaction processing', async () => {
    const process = vi.fn(async (): Promise<ScanProcessingResult> => ({
      kind: 'unauthenticated',
    }));

    const app = await createApp({ process });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      expect(response.statusCode).toBe(401);
      expect(process).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });

  it.each([
    new DatabaseError('DATABASE_UNAVAILABLE'),
    new DatabaseError('DATABASE_TIMEOUT'),
    new DatabaseError('DATABASE_CONFLICT', true),
    new DatabaseError('DATABASE_COMMIT_UNKNOWN'),
    new AttendancePolicyUnavailableError(),
  ])('returns a safe temporary failure', async (error) => {
    const process = vi.fn(async () => {
      throw error;
    });

    const app = await createApp({ process });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      expect(response.statusCode).toBe(503);

      expect(response.json()).toMatchObject({
        error: {
          code: 'SERVICE_UNAVAILABLE',
        },
      });

      expect(response.body).not.toContain(error.message);
      expect(process).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });

  it('sanitizes unexpected internal failures', async () => {
    const process = vi.fn(async () => {
      throw new Error('private-internal-diagnostic');
    });

    const app = await createApp({ process });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      expect(response.statusCode).toBe(500);

      expect(response.body).not.toContain('private-internal-diagnostic');
    } finally {
      await app.close();
    }
  });

  it('fails closed when no attendance processor is configured', async () => {
    const app = await createApp();

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      expect(response.statusCode).toBe(503);
    } finally {
      await app.close();
    }
  });

  it('preserves the existing device identity endpoint', async () => {
    const app = await createApp();

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/kiosk/me',
        headers: { authorization },
      });

      expect(response.statusCode).toBe(200);

      expect(response.json()).toEqual({
        device: {
          deviceId,
          deviceName: 'Integration kiosk',
        },
      });
    } finally {
      await app.close();
    }
  });
});

describe('successful attendance HTTP responses', () => {
  const welcome: KioskScanResponse = {
    outcome: 'WELCOME',
    attendanceAction: 'ENTRY',
    person: {
      firstName: 'Test',
      department: 'Engineering',
    },
    scannedAt: scan.scannedAt,
  };

  it.each(['processed', 'replay'] as const)('returns a canonical response for %s', async (kind) => {
    const process = vi.fn(async (): Promise<ScanProcessingResult> => ({
      kind,
      status: 200,
      response: welcome,
    }));

    const app = await createApp({ process });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(welcome);

      expect(
        KioskScanExchangeSchema.safeParse({
          request: scan,
          response: response.json(),
        }).success,
      ).toBe(true);

      expect(response.headers['cache-control']).toBe('no-store');

      expect(response.body).not.toContain(token);
      expect(response.body).not.toContain(tokenHash);

      expect(process).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });

  it.each(['INVALID_ID', 'INACTIVE_ID'] as const)(
    'returns %s without disclosing person information',
    async (outcome) => {
      const expected: KioskScanResponse = {
        outcome,
        scannedAt: scan.scannedAt,
      };

      const process = vi.fn(async (): Promise<ScanProcessingResult> => ({
        kind: 'processed',
        status: 200,
        response: expected,
      }));

      const app = await createApp({ process });

      try {
        const response = await app.inject({
          method: 'POST',
          url: '/api/kiosk/scan',
          headers: { authorization },
          payload: scan,
        });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual(expected);
        expect(response.json()).not.toHaveProperty('person');
        expect(response.json()).not.toHaveProperty('attendanceAction');
      } finally {
        await app.close();
      }
    },
  );

  it('returns an identical response when replaying the original scan', async () => {
    const process = vi.fn<AttendanceHttpProcessor['process']>();

    process
      .mockResolvedValueOnce({
        kind: 'processed',
        status: 200,
        response: welcome,
      })
      .mockResolvedValueOnce({
        kind: 'replay',
        status: 200,
        response: welcome,
      });

    const app = await createApp({ process });

    try {
      const first = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      const second = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      expect(second.body).toBe(first.body);

      expect(process).toHaveBeenCalledTimes(2);

      for (const [input] of process.mock.calls) {
        expect(input.request).toEqual(scan);
        expect(input.deviceId).toBe(deviceId);
      }
    } finally {
      await app.close();
    }
  });

  it('rejects a processor response bound to another timestamp', async () => {
    const process = vi.fn(async (): Promise<ScanProcessingResult> => ({
      kind: 'processed',
      status: 200,
      response: {
        ...welcome,
        scannedAt: '2026-12-13T08:00:00Z',
      },
    }));

    const app = await createApp({ process });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      expect(response.statusCode).toBe(500);

      expect(ApiErrorResponseSchema.safeParse(response.json()).success).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('returns canonical errors for temporary failures', async () => {
    const process = vi.fn(async () => {
      throw new DatabaseError('DATABASE_COMMIT_UNKNOWN');
    });

    const app = await createApp({ process });

    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/kiosk/scan',
        headers: { authorization },
        payload: scan,
      });

      expect(response.statusCode).toBe(503);

      expect(ApiErrorResponseSchema.safeParse(response.json()).success).toBe(true);
    } finally {
      await app.close();
    }
  });
});
