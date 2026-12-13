import { describe, expect, it } from 'vitest';

import { KioskModeSchema, KioskScanRequestSchema, KioskScanResponseSchema } from '../src/index.js';

describe('Kiosk API contracts', () => {
  it('accepts ENTRY_ONLY mode', () => {
    expect(KioskModeSchema.parse('ENTRY_ONLY')).toBe('ENTRY_ONLY');
  });

  it('accepts ENTRY_EXIT mode', () => {
    expect(KioskModeSchema.parse('ENTRY_EXIT')).toBe('ENTRY_EXIT');
  });

  it('rejects an unsupported kiosk mode', () => {
    expect(KioskModeSchema.safeParse('ENTRY').success).toBe(false);
  });

  it('accepts a valid scan request', () => {
    expect(
      KioskScanRequestSchema.safeParse({
        scanId: '550e8400-e29b-41d4-a716-446655440000',
        barcode: 'STUDENT-001',
        scannedAt: '2026-12-10T10:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('rejects an invalid scan ID', () => {
    expect(
      KioskScanRequestSchema.safeParse({
        scanId: 'not-a-uuid',
        barcode: 'STUDENT-001',
        scannedAt: '2026-12-10T10:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('rejects an empty barcode', () => {
    expect(
      KioskScanRequestSchema.safeParse({
        scanId: '550e8400-e29b-41d4-a716-446655440000',
        barcode: '   ',
        scannedAt: '2026-12-10T10:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('rejects a timestamp with a non-UTC offset', () => {
    expect(
      KioskScanRequestSchema.safeParse({
        scanId: '550e8400-e29b-41d4-a716-446655440000',
        barcode: 'STUDENT-001',
        scannedAt: '2026-12-10T15:30:00+05:30',
      }).success,
    ).toBe(false);
  });

  it('rejects a timestamp without a timezone', () => {
    expect(
      KioskScanRequestSchema.safeParse({
        scanId: '550e8400-e29b-41d4-a716-446655440000',
        barcode: 'STUDENT-001',
        scannedAt: '2026-12-10T10:00:00',
      }).success,
    ).toBe(false);
  });

  it('accepts a WELCOME response', () => {
    const result = KioskScanResponseSchema.safeParse({
      outcome: 'WELCOME',
      attendanceAction: 'ENTRY',
      person: {
        firstName: 'Aarav',
        department: 'Computer Engineering',
      },
      scannedAt: '2026-12-10T10:00:00.000Z',
    });

    expect(result.success).toBe(true);
  });

  it('accepts a GOODBYE response', () => {
    const result = KioskScanResponseSchema.safeParse({
      outcome: 'GOODBYE',
      attendanceAction: 'EXIT',
      person: {
        firstName: 'Aarav',
        department: 'Computer Engineering',
      },
      scannedAt: '2026-12-10T16:00:00.000Z',
    });

    expect(result.success).toBe(true);
  });

  it('accepts an INVALID_ID response without personal details', () => {
    const result = KioskScanResponseSchema.safeParse({
      outcome: 'INVALID_ID',
      scannedAt: '2026-12-10T10:00:00.000Z',
    });

    expect(result.success).toBe(true);
  });

  it('rejects a WELCOME response with an EXIT action', () => {
    const result = KioskScanResponseSchema.safeParse({
      outcome: 'WELCOME',
      attendanceAction: 'EXIT',
      person: {
        firstName: 'Aarav',
        department: 'Computer Engineering',
      },
      scannedAt: '2026-12-10T10:00:00.000Z',
    });

    expect(result.success).toBe(false);
  });

  it('rejects extra fields such as deviceId in a scan request', () => {
    expect(
      KioskScanRequestSchema.safeParse({
        scanId: '550e8400-e29b-41d4-a716-446655440000',
        barcode: 'STUDENT-001',
        scannedAt: '2026-12-10T10:00:00.000Z',
        deviceId: 'KIOSK-001',
      }).success,
    ).toBe(false);
  });
});
