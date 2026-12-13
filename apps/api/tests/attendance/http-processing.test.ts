import { describe, expect, it, vi } from 'vitest';

import type { FastifyRequest } from 'fastify';

import { DatabaseError, type DatabaseErrorCode } from '../../src/lib/database/errors.js';

import { AttendancePolicyUnavailableError } from '../../src/attendance/policy.js';

import {
  mapAttendanceProcessingError,
  processAttendanceHttpRequest,
} from '../../src/attendance/http-processing.js';

import { hashToken } from '../../src/auth/crypto/tokens.js';

import type { ScanProcessingResult } from '../../src/attendance/scan-processing.service.js';

const deviceId = '10000000-0000-4000-8000-000000000001';

const token = Buffer.alloc(32, 7).toString('base64url');

const authorization = `Bearer ${token}`;

const receivedAt = '2026-12-13T07:01:00.000Z';

const scan = {
  scanId: '20000000-0000-4000-8000-000000000001',
  barcode: 'XIE12345',
  scannedAt: '2026-12-13T07:00:00.123456Z',
};

function request(body: unknown = scan): FastifyRequest {
  return {
    body,
    auth: {
      kind: 'kiosk',
      deviceId,
      deviceName: 'Test kiosk',
    },
    headers: { authorization },
    raw: {
      rawHeaders: ['Authorization', authorization],
    },
  } as unknown as FastifyRequest;
}

describe('attendance HTTP failure mapping', () => {
  const temporaryErrors: DatabaseErrorCode[] = [
    'DATABASE_UNAVAILABLE',
    'DATABASE_TIMEOUT',
    'DATABASE_CONFLICT',
    'DATABASE_COMMIT_UNKNOWN',
    'DATABASE_CLOSED',
  ];

  it.each(temporaryErrors)('maps %s to a safe temporary failure', (code) => {
    expect(() => mapAttendanceProcessingError(new DatabaseError(code))).toThrow(
      expect.objectContaining({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
      }),
    );
  });

  it('maps an unapproved policy to temporary failure', () => {
    expect(() => mapAttendanceProcessingError(new AttendancePolicyUnavailableError())).toThrow(
      expect.objectContaining({
        statusCode: 503,
      }),
    );
  });

  const internalErrors: DatabaseErrorCode[] = [
    'DATABASE_PERMISSION_DENIED',
    'DATABASE_IDENTITY_INVALID',
    'DATABASE_CONSTRAINT_VIOLATION',
    'DATABASE_TRANSACTION_FAILED',
    'DATABASE_ERROR',
  ];

  it.each(internalErrors)('does not misclassify %s as a payload conflict', (code) => {
    const error = new DatabaseError(code);

    expect(() => mapAttendanceProcessingError(error)).toThrow(error);
  });

  it('preserves unexpected errors for the central handler', () => {
    const error = new Error('internal failure');

    expect(() => mapAttendanceProcessingError(error)).toThrow(error);
  });
});

describe('attendance HTTP processing adapter', () => {
  it('binds the verified device and server receipt timestamp', async () => {
    const process = vi.fn(async (): Promise<ScanProcessingResult> => ({
      kind: 'conflict',
    }));

    await expect(
      processAttendanceHttpRequest(request(), { process }, () => receivedAt),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'IDEMPOTENCY_CONFLICT',
    });

    expect(process).toHaveBeenCalledExactlyOnceWith({
      deviceId,
      credentialHash: hashToken(token),
      request: scan,
      receivedAt,
    });
  });

  it('maps transaction-bound credential rejection to 401', async () => {
    const process = vi.fn(async (): Promise<ScanProcessingResult> => ({
      kind: 'unauthenticated',
    }));

    await expect(processAttendanceHttpRequest(request(), { process })).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHENTICATED',
    });
  });

  it('does not repeat an uncertain commit', async () => {
    const process = vi.fn(async () => {
      throw new DatabaseError('DATABASE_COMMIT_UNKNOWN');
    });

    await expect(processAttendanceHttpRequest(request(), { process })).rejects.toMatchObject({
      statusCode: 503,
    });

    expect(process).toHaveBeenCalledTimes(1);
  });

  it('rejects malformed input before processing', async () => {
    const process = vi.fn();

    await expect(processAttendanceHttpRequest(request({}), { process })).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(process).not.toHaveBeenCalled();
  });

  it('rejects unsupported database timestamp precision', async () => {
    const process = vi.fn();

    await expect(
      processAttendanceHttpRequest(
        request({
          ...scan,
          scannedAt: '2026-12-13T07:00:00.1234567Z',
        }),
        { process },
      ),
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(process).not.toHaveBeenCalled();
  });
});
