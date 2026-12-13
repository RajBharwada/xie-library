import { KioskScanExchangeSchema, type KioskScanResponse } from '@xie-library/shared';

import type { FastifyRequest } from 'fastify';

import { AppError } from '../lib/errors.js';

import { DatabaseError } from '../lib/database/errors.js';

import { AttendancePolicyUnavailableError } from './policy.js';

import { requireAuthenticatedAttendanceDevice } from './authenticated-device.js';

import { parseAttendanceHttpRequest } from './http-request.js';

import type { AttendanceScanProcessingService } from './scan-processing.service.js';

export type AttendanceHttpProcessor = Pick<AttendanceScanProcessingService, 'process'>;

function temporaryFailure(): AppError {
  return new AppError(
    503,
    'SERVICE_UNAVAILABLE',
    'Attendance processing is temporarily unavailable. Retry the original scan.',
  );
}

export function mapAttendanceProcessingError(error: unknown): never {
  if (error instanceof AttendancePolicyUnavailableError) {
    throw temporaryFailure();
  }

  if (error instanceof DatabaseError) {
    switch (error.code) {
      case 'DATABASE_UNAVAILABLE':
      case 'DATABASE_TIMEOUT':
      case 'DATABASE_CONFLICT':
      case 'DATABASE_COMMIT_UNKNOWN':
      case 'DATABASE_CLOSED':
        throw temporaryFailure();
    }
  }

  throw error;
}

export async function processAttendanceHttpRequest(
  request: FastifyRequest,
  processor: AttendanceHttpProcessor,
  clock: () => string = () => new Date().toISOString(),
): Promise<KioskScanResponse> {
  const device = requireAuthenticatedAttendanceDevice(request);

  const scan = parseAttendanceHttpRequest(request.body);

  const fraction = scan.scannedAt.slice(19, -1).replace(/^\./, '').replace(/0+$/, '');

  if (fraction.length > 6) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Unsupported scan timestamp precision');
  }

  const receivedAt = clock();

  try {
    const result = await processor.process({
      deviceId: device.deviceId,
      credentialHash: device.credentialHash,
      request: scan,
      receivedAt,
    });

    switch (result.kind) {
      case 'unauthenticated':
        throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');

      case 'conflict':
        throw new AppError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Scan identifier was previously used with a different payload',
        );

      case 'processed':
      case 'replay':
        return KioskScanExchangeSchema.parse({
          request: scan,
          response: result.response,
        }).response;

      default:
        throw new Error('ATTENDANCE_UNEXPECTED_PROCESSING_RESULT');
    }
  } catch (error) {
    return mapAttendanceProcessingError(error);
  }
}
