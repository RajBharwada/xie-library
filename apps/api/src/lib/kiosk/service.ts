
import type {
  KioskScanRequest,
  KioskScanResponse,
} from '@xie-library/shared';

import type { KioskAuthContext } from '../../auth/types/context.js';

/**
 * Handles the complete kiosk scan operation.
 *
 * Device identity is supplied by the authenticated kiosk context,
 * never by the client request body.
 *
 * The implementation will:
 * 1. Load administrator-configured kiosk settings.
 * 2. Find the student using the scanned barcode.
 * 3. Check the student's active status.
 * 4. Determine ENTRY or EXIT.
 * 5. Apply duplicate-scan and idempotency protection.
 * 6. Save attendance safely using a database transaction.
 */
export interface KioskScanService {
  scan(
    context: KioskAuthContext,
    request: KioskScanRequest,
  ): Promise<KioskScanResponse>;
}
