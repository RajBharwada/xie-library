import { describe, expect, it } from 'vitest';

import {
  KioskModeSchema,
  KioskScanRequestSchema,
  KioskScanResponseSchema,
} from '../src/index.js';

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

  it('accepts a valid barcode request', () => {
    expect(
      KioskScanRequestSchema.safeParse({
        barcode: 'STUDENT-001',
      }).success,
    ).toBe(true);
  });

  it('rejects an empty barcode request', () => {
    expect(
      KioskScanRequestSchema.safeParse({
        barcode: '   ',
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
});
