import { createHash } from 'node:crypto';

import {
  KioskScanRequestSchema,
  UtcTimestampSchema,
  type KioskScanRequest,
} from '@xie-library/shared';

/**
 * Canonicalizes equivalent UTC timestamp representations
 * without converting through JavaScript Date.
 */
export function canonicalScanTimestamp(input: string): string {
  const timestamp = UtcTimestampSchema.parse(input);

  const whole = timestamp.slice(0, 19);

  const fraction = timestamp.slice(19, -1).replace(/^\./, '').replace(/0+$/, '');

  return fraction.length === 0 ? `${whole}Z` : `${whole}.${fraction}Z`;
}

/**
 * Device and scan identities are handled separately by
 * the composite database primary key.
 */
export function fingerprintScan(input: KioskScanRequest): string {
  const request = KioskScanRequestSchema.parse(input);

  const payload = JSON.stringify([
    'xie-kiosk-scan-v1',
    request.barcode,
    canonicalScanTimestamp(request.scannedAt),
  ]);

  return createHash('sha256').update(payload, 'utf8').digest('hex');
}
