import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerAuthentication } from '../src/middleware/authentication.js';

import type { KioskAuthContext } from '../src/auth/types/context.js';

import Fastify, { type FastifyInstance } from 'fastify';

import type { KioskScanRequest, KioskScanResponse } from '@xie-library/shared';

import { registerErrorHandler } from '../src/middleware/error-handler.js';
import { registerSecurity } from '../src/middleware/security.js';
import { kioskRoutes } from '../src/routes/kiosk.js';
import type { KioskScanService } from '../src/lib/kiosk/service.js';

describe('Kiosk scan endpoint', () => {
  let app: FastifyInstance;
  let scan: ReturnType<typeof vi.fn>;

  const kioskContext: KioskAuthContext = {
    kind: 'kiosk',
    deviceId: 'test-kiosk',
    deviceName: 'Synthetic Kiosk',
  };

  const welcomeResponse: KioskScanResponse = {
    outcome: 'WELCOME',
    attendanceAction: 'ENTRY',
    person: {
      firstName: 'Aarav',
      department: 'CSE',
    },
    scannedAt: '2026-12-10T10:00:00.000Z',
  };

  const goodbyeResponse: KioskScanResponse = {
    outcome: 'GOODBYE',
    attendanceAction: 'EXIT',
    person: {
      firstName: 'Aarav',
      department: 'CSE',
    },
    scannedAt: '2026-12-10T16:00:00.000Z',
  };

  const validScanRequest: KioskScanRequest = {
    scanId: '550e8400-e29b-41d4-a716-446655440000',
    barcode: 'STU001',
    scannedAt: '2026-12-10T10:00:00.000Z',
  };

  beforeEach(async () => {
    scan = vi.fn();

    const service: KioskScanService = {
      scan: (context, request) => scan(context, request),
    };

    app = Fastify({ logger: false });

    registerErrorHandler(app);
    await registerSecurity(app);
    await registerAuthentication(app);

    // Test-only authentication injection.
    // This must never be added to production application code.
    app.addHook('onRequest', async (request) => {
      const identity = request.headers['x-test-identity'];

      if (identity === 'anonymous') {
        request.auth = { kind: 'anonymous' };
      } else if (identity === 'staff') {
        request.auth = {
          kind: 'staff',
          staff: {
            id: '550e8400-e29b-41d4-a716-446655440000',
            xieId: 'TEST001',
            fullName: 'Synthetic Staff',
            email: 'staff@example.com',
            role: 'faculty',
          },
          sessionIdHash: 'a'.repeat(64),
        };
      } else {
        request.auth = kioskContext;
      }
    });

    await app.register(kioskRoutes, {
      prefix: '/api',
      service,
    });

    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('accepts a valid barcode and returns WELCOME', async () => {
    scan.mockResolvedValue(welcomeResponse);

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: validScanRequest,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(welcomeResponse);
    expect(scan).toHaveBeenCalledWith(kioskContext, validScanRequest);
  });

  it('returns GOODBYE when the service processes an exit', async () => {
    scan.mockResolvedValue(goodbyeResponse);

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: validScanRequest,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(goodbyeResponse);
  });

  it('rejects an empty barcode', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        ...validScanRequest,
        barcode: '',
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
    expect(scan).not.toHaveBeenCalled();
  });

  it('rejects a request without a barcode', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        scanId: validScanRequest.scanId,
        scannedAt: validScanRequest.scannedAt,
      },
    });

    expect(response.statusCode).toBe(400);
    expect(scan).not.toHaveBeenCalled();
  });

  it('trims whitespace from the barcode before processing', async () => {
    scan.mockResolvedValue(welcomeResponse);

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        ...validScanRequest,
        barcode: '  STU001  ',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(scan).toHaveBeenCalledWith(kioskContext, {
      ...validScanRequest,
      barcode: 'STU001',
    });
  });

  it('returns INVALID_ID when the barcode is unknown', async () => {
    scan.mockResolvedValue({
      outcome: 'INVALID_ID',
      scannedAt: '2026-12-10T10:00:00.000Z',
    });

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        ...validScanRequest,
        barcode: 'UNKNOWN',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().outcome).toBe('INVALID_ID');
  });

  it('returns a safe server error if the service response is invalid', async () => {
    scan.mockResolvedValue({
      outcome: 'WELCOME',
      attendanceAction: 'EXIT',
      scannedAt: 'invalid-date',
    });

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: validScanRequest,
    });

    expect(response.statusCode).toBe(500);
    expect(response.json().error.code).toBe('INVALID_KIOSK_RESPONSE');
  });

  it('does not expose unexpected service errors to the client', async () => {
    scan.mockRejectedValue(new Error('Internal database connection details'));

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: validScanRequest,
    });

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('Internal database connection details');
  });

  it('rejects anonymous requests before processing a scan', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      headers: {
        'x-test-identity': 'anonymous',
      },
      payload: validScanRequest,
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('UNAUTHENTICATED');
    expect(scan).not.toHaveBeenCalled();
  });

  it('rejects staff requests from using the kiosk endpoint', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      headers: {
        'x-test-identity': 'staff',
      },
      payload: validScanRequest,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('FORBIDDEN');
    expect(scan).not.toHaveBeenCalled();
  });
});
