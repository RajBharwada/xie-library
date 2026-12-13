import { describe, expect, it } from 'vitest';

import { parseAttendanceHttpRequest } from '../../src/attendance/http-request.js';

const scan = {
  scanId: '10000000-0000-4000-8000-000000000001',
  barcode: 'XIE12345',
  scannedAt: '2026-12-13T07:00:00.123456Z',
};

describe('attendance HTTP request validation', () => {
  it('preserves the canonical scan payload', () => {
    expect(parseAttendanceHttpRequest(scan)).toEqual(scan);
  });

  it('preserves fractional timestamp precision', () => {
    expect(parseAttendanceHttpRequest(scan).scannedAt).toBe(scan.scannedAt);
  });

  it.each([
    null,
    undefined,
    [],
    {},
    { ...scan, scanId: 'invalid' },
    { ...scan, scannedAt: 'invalid' },
    { ...scan, barcode: '' },
    { ...scan, deviceId: scan.scanId },
    { ...scan, credentialHash: 'a'.repeat(64) },
    { ...scan, attendanceAction: 'ENTRY' },
    { ...scan, mode: 'entry_exit' },
  ])('rejects invalid or unauthorized request fields', (body) => {
    expect(() => parseAttendanceHttpRequest(body)).toThrow('Invalid request data');
  });
});
