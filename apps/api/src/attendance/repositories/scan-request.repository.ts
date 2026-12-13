import {
  KioskDeviceIdSchema,
  KioskScanRequestSchema,
  KioskScanResponseSchema,
  KioskScanExchangeSchema,
  RequestIdSchema,
  UtcTimestampSchema,
  compareUtcTimestamps,
  type KioskScanRequest,
  type KioskScanResponse,
} from '@xie-library/shared';

import type { DatabaseQueryable } from '../../lib/database/query.js';

import { fingerprintScan } from '../scan-fingerprint.js';

interface ScanRequestRow {
  request_hash: string;
  http_status: number;
  response: unknown;
}

export type ScanReplayResult =
  | { kind: 'missing' }
  | { kind: 'conflict' }
  | {
      kind: 'replay';
      status: 200;
      response: KioskScanResponse;
    };

export interface PersistScanResult {
  deviceId: string;
  request: KioskScanRequest;
  response: KioskScanResponse;
  receivedAt: string;
  processedAt: string;
}

export class PostgresScanRequestRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  async find(deviceIdInput: string, requestInput: KioskScanRequest): Promise<ScanReplayResult> {
    const deviceId = KioskDeviceIdSchema.parse(deviceIdInput);

    const request = KioskScanRequestSchema.parse(requestInput);

    const result = await this.database.query<ScanRequestRow>(
      `
          SELECT request_hash, http_status, response
          FROM public.kiosk_scan_requests
          WHERE device_id = $1::uuid
            AND scan_id = $2::uuid
        `,
      [deviceId, request.scanId],
    );

    if (result.rows.length === 0) {
      return { kind: 'missing' };
    }

    if (result.rows.length !== 1) {
      throw new Error('SCAN_REQUEST_UNEXPECTED_ROW_COUNT');
    }

    const row = result.rows[0];

    if (row === undefined || !/^[0-9a-f]{64}$/.test(row.request_hash)) {
      throw new Error('SCAN_REQUEST_INVALID_RECORD');
    }

    if (row.request_hash !== fingerprintScan(request)) {
      return { kind: 'conflict' };
    }

    if (row.http_status !== 200) {
      throw new Error('SCAN_REQUEST_UNSUPPORTED_STORED_STATUS');
    }

    const response = KioskScanResponseSchema.safeParse(row.response);

    if (!response.success) {
      throw new Error('SCAN_REQUEST_INVALID_STORED_RESPONSE');
    }

    if (
      !KioskScanExchangeSchema.safeParse({
        request,
        response: response.data,
      }).success
    ) {
      throw new Error('SCAN_REQUEST_INVALID_STORED_EXCHANGE');
    }

    return {
      kind: 'replay',
      status: 200,
      response: response.data,
    };
  }

  /**
   * Must execute within the same transaction as the
   * corresponding attendance operation.
   *
   * A uniqueness violation must abort the transaction.
   */
  async insert(input: PersistScanResult): Promise<void> {
    const deviceId = KioskDeviceIdSchema.parse(input.deviceId);

    const exchange = KioskScanExchangeSchema.parse({
      request: input.request,
      response: input.response,
    });

    const scanId = RequestIdSchema.parse(exchange.request.scanId);

    const receivedAt = UtcTimestampSchema.parse(input.receivedAt);

    const processedAt = UtcTimestampSchema.parse(input.processedAt);

    if (compareUtcTimestamps(processedAt, receivedAt) === -1) {
      throw new Error('SCAN_REQUEST_INVALID_PROCESSING_ORDER');
    }

    const result = await this.database.query(
      `
        INSERT INTO public.kiosk_scan_requests (
          device_id,
          scan_id,
          request_hash,
          scanned_at,
          received_at,
          processed_at,
          http_status,
          response
        )
        VALUES (
          $1::uuid,
          $2::uuid,
          $3,
          $4::timestamptz,
          $5::timestamptz,
          $6::timestamptz,
          200,
          $7::jsonb
        )
      `,
      [
        deviceId,
        scanId,
        fingerprintScan(exchange.request),
        exchange.request.scannedAt,
        receivedAt,
        processedAt,
        JSON.stringify(exchange.response),
      ],
    );

    if (result.rowCount !== 1) {
      throw new Error('SCAN_REQUEST_INSERT_FAILED');
    }
  }
}
