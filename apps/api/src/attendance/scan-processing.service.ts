import {
  KioskDeviceIdSchema,
  KioskScanRequestSchema,
  KioskScanExchangeSchema,
  UtcTimestampSchema,
  compareUtcTimestamps,
  type KioskScanRequest,
  type KioskScanResponse,
} from '@xie-library/shared';

import type { DatabaseQueryable } from '../lib/database/query.js';

import { createAttendanceRepositories } from './repositories/index.js';

import type { AttendancePolicy } from './policy.js';

export interface AttendanceTransactionRunner {
  transaction<T>(operation: (transaction: DatabaseQueryable) => Promise<T>): Promise<T>;
}

export interface AuthenticatedScanInput {
  deviceId: string;
  credentialHash: string;
  request: KioskScanRequest;
  receivedAt: string;
}

export type ScanProcessingResult =
  | { kind: 'unauthenticated' }
  | { kind: 'conflict' }
  | {
      kind: 'processed' | 'replay';
      status: 200;
      response: KioskScanResponse;
    };

export interface AttendanceClock {
  now(): string;
}

const systemClock: AttendanceClock = {
  now: () => new Date().toISOString(),
};

function requireDatabasePrecision(timestamp: string): void {
  const fraction = timestamp.slice(19, -1).replace(/^\./, '').replace(/0+$/, '');

  if (fraction.length > 6) {
    throw new Error('ATTENDANCE_TIMESTAMP_PRECISION_UNSUPPORTED');
  }
}

export class AttendanceScanProcessingService {
  constructor(
    private readonly database: AttendanceTransactionRunner,
    private readonly policy: AttendancePolicy,
    private readonly clock: AttendanceClock = systemClock,
  ) {}

  async process(input: AuthenticatedScanInput): Promise<ScanProcessingResult> {
    const deviceId = KioskDeviceIdSchema.parse(input.deviceId);

    const request = KioskScanRequestSchema.parse(input.request);

    const receivedAt = UtcTimestampSchema.parse(input.receivedAt);

    const credentialHash = input.credentialHash;

    if (!/^[0-9a-f]{64}$/.test(credentialHash)) {
      throw new Error('ATTENDANCE_INVALID_CREDENTIAL_HASH');
    }

    requireDatabasePrecision(request.scannedAt);
    requireDatabasePrecision(receivedAt);

    return this.database.transaction(async (transaction): Promise<ScanProcessingResult> => {
      const repositories = createAttendanceRepositories(transaction);

      const authenticated = await repositories.devices.lockAuthenticatedDevice(
        deviceId,
        credentialHash,
      );

      if (!authenticated) {
        return { kind: 'unauthenticated' };
      }

      const existing = await repositories.requests.find(deviceId, request);

      if (existing.kind === 'conflict') {
        return { kind: 'conflict' };
      }

      if (existing.kind === 'replay') {
        return existing;
      }

      const person = await repositories.people.findAndLock(request.barcode);

      const settings = await repositories.settings.read();

      const latestVisit =
        person === null ? null : await repositories.visits.findLatest(person.xieId);

      const openVisit = person === null ? null : await repositories.visits.findOpen(person.xieId);

      const decision = this.policy.evaluate({
        request: Object.freeze({ ...request }),
        settings: Object.freeze({ ...settings }),
        person: person === null ? null : Object.freeze({ ...person }),
        latestVisit: latestVisit === null ? null : Object.freeze({ ...latestVisit }),
        openVisit: openVisit === null ? null : Object.freeze({ ...openVisit }),
        receivedAt,
      });

      const exchange = KioskScanExchangeSchema.parse({
        request,
        response: decision.response,
      });

      const mutation = decision.mutation;

      switch (mutation.kind) {
        case 'none':
          if (exchange.response.outcome === 'WELCOME' || exchange.response.outcome === 'GOODBYE') {
            throw new Error('ATTENDANCE_RESPONSE_MUTATION_MISMATCH');
          }

          break;

        case 'entry':
          if (
            person === null ||
            !person.isActive ||
            openVisit !== null ||
            mutation.mode !== settings.scanMode ||
            exchange.response.outcome !== 'WELCOME'
          ) {
            throw new Error('ATTENDANCE_INVALID_ENTRY_DECISION');
          }

          await repositories.visits.insertEntry(person, request.scannedAt, mutation.mode);

          break;

        case 'exit':
          if (
            person === null ||
            !person.isActive ||
            openVisit === null ||
            mutation.visitId !== openVisit.id ||
            exchange.response.outcome !== 'GOODBYE'
          ) {
            throw new Error('ATTENDANCE_INVALID_EXIT_DECISION');
          }

          if (compareUtcTimestamps(request.scannedAt, openVisit.entryAt) === -1) {
            throw new Error('ATTENDANCE_EXIT_PRECEDES_ENTRY');
          }

          await repositories.visits.recordExit(person.xieId, mutation.visitId, request.scannedAt);

          break;

        default:
          throw new Error('ATTENDANCE_UNSUPPORTED_MUTATION');
      }

      const processedAt = UtcTimestampSchema.parse(this.clock.now());

      requireDatabasePrecision(processedAt);

      await repositories.requests.insert({
        deviceId,
        request,
        response: exchange.response,
        receivedAt,
        processedAt,
      });

      return {
        kind: 'processed',
        status: 200,
        response: exchange.response,
      };
    });
  }
}
