import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Fastify, { type FastifyInstance } from 'fastify';

import type {
  KioskScanRequest,
  KioskScanResponse,
} from '@xie-library/shared';

import { registerErrorHandler } from '../src/middleware/error-handler.js';
import { registerSecurity } from '../src/middleware/security.js';
import { kioskRoutes } from '../src/routes/kiosk.js';
import type { KioskScanService } from '../src/lib/kiosk/service.js';

describe('Kiosk scan endpoint', () => {
  let app: FastifyInstance;
  let processScan: ReturnType<typeof vi.fn>;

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

  beforeEach(async () => {
    processScan = vi.fn();

    const service: KioskScanService = {
      processScan: (request: KioskScanRequest) => processScan(request),
    };

    app = Fastify({ logger: false });

    registerErrorHandler(app);
    await registerSecurity(app);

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
    processScan.mockResolvedValue(welcomeResponse);

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        barcode: 'STU001',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(welcomeResponse);
    expect(processScan).toHaveBeenCalledWith({
      barcode: 'STU001',
    });
  });

  it('returns GOODBYE when the service processes an exit', async () => {
    processScan.mockResolvedValue(goodbyeResponse);

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        barcode: 'STU001',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(goodbyeResponse);
  });

  it('rejects an empty barcode', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        barcode: '',
      },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
    expect(processScan).not.toHaveBeenCalled();
  });

  it('rejects a request without a barcode', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {},
    });

    expect(response.statusCode).toBe(400);
    expect(processScan).not.toHaveBeenCalled();
  });

  it('trims whitespace from the barcode before processing', async () => {
    processScan.mockResolvedValue(welcomeResponse);

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        barcode: '  STU001  ',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(processScan).toHaveBeenCalledWith({
      barcode: 'STU001',
    });
  });

  it('returns INVALID_ID when the barcode is unknown', async () => {
    processScan.mockResolvedValue({
      outcome: 'INVALID_ID',
      scannedAt: '2026-12-10T10:00:00.000Z',
    });

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        barcode: 'UNKNOWN',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().outcome).toBe('INVALID_ID');
  });

  it('returns a safe server error if the service response is invalid', async () => {
    processScan.mockResolvedValue({
      outcome: 'WELCOME',
      attendanceAction: 'EXIT',
      scannedAt: 'invalid-date',
    });

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        barcode: 'STU001',
      },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json().error.code).toBe('INVALID_KIOSK_RESPONSE');
  });

  it('does not expose unexpected service errors to the client', async () => {
    processScan.mockRejectedValue(
      new Error('Internal database connection details'),
    );

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: {
        barcode: 'STU001',
      },
    });

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('Internal database connection details');
  });
});
