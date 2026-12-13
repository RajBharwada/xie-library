import { describe, expect, it } from 'vitest';

import { canonicalScanTimestamp, fingerprintScan } from '../../src/attendance/scan-fingerprint.js';

const request = {
  scanId: '12345678-1234-4234-8234-123456789abc',
  barcode: 'TEST-001',
  scannedAt: '2026-12-13T04:00:00.1Z',
};

describe('scan fingerprint', () => {
  it('canonicalizes equivalent fractional representations', () => {
    expect(canonicalScanTimestamp('2026-12-13T04:00:00.100000Z')).toBe(request.scannedAt);
  });

  it('canonicalizes zero fractional seconds', () => {
    expect(canonicalScanTimestamp('2026-12-13T04:00:00.000Z')).toBe('2026-12-13T04:00:00Z');
  });

  it('produces a SHA-256 hexadecimal fingerprint', () => {
    expect(fingerprintScan(request)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is deterministic', () => {
    expect(fingerprintScan(request)).toBe(fingerprintScan({ ...request }));
  });

  it('preserves equivalent timestamp identity', () => {
    expect(fingerprintScan(request)).toBe(
      fingerprintScan({
        ...request,
        scannedAt: '2026-12-13T04:00:00.100Z',
      }),
    );
  });

  it('distinguishes different fractional instants', () => {
    expect(fingerprintScan(request)).not.toBe(
      fingerprintScan({
        ...request,
        scannedAt: '2026-12-13T04:00:00.100001Z',
      }),
    );
  });

  it('distinguishes different barcodes', () => {
    expect(fingerprintScan(request)).not.toBe(
      fingerprintScan({
        ...request,
        barcode: 'TEST-002',
      }),
    );
  });

  it('keeps scan identity separate from payload identity', () => {
    expect(fingerprintScan(request)).toBe(
      fingerprintScan({
        ...request,
        scanId: '87654321-1234-4234-8234-123456789abc',
      }),
    );
  });

  it('rejects invalid timestamps', () => {
    expect(() =>
      fingerprintScan({
        ...request,
        scannedAt: 'invalid',
      }),
    ).toThrow();
  });

  it('rejects additional client device identity fields', () => {
    expect(() =>
      fingerprintScan({
        ...request,
        deviceId: 'untrusted-device',
      } as typeof request),
    ).toThrow();
  });
});
