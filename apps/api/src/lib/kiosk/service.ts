import type {
  KioskScanRequest,
  KioskScanResponse,
} from '@xie-library/shared';

/**
 * Handles the complete kiosk scan operation.
 *
 * The implementation will:
 * 1. Read the administrator-configured kiosk mode.
 * 2. Find the student using the scanned barcode.
 * 3. Check the student's active status.
 * 4. Determine whether the action is ENTRY or EXIT.
 * 5. Apply duplicate-scan protection.
 * 6. Save attendance safely using a database transaction.
 *
 * Database operations must be atomic to prevent concurrent
 * scans from creating duplicate attendance records.
 */
export interface KioskScanService {
  processScan(
    request: KioskScanRequest,
  ): Promise<KioskScanResponse>;
}
