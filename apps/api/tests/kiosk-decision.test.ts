import { describe, expect, it } from 'vitest';

import {
  decideKioskScan,
  type KioskScanDecisionInput,
} from '../src/lib/kiosk/decision.js';

const person = {
  firstName: 'Aarav',
  department: 'Computer Engineering',
  isActive: true,
};

const baseInput: KioskScanDecisionInput = {
  person,
  mode: 'ENTRY_ONLY',
  hasOpenVisit: false,
  lastSuccessfulScanAtMs: null,
  lastSuccessfulScanAction: null,
  nowMs: 100_000,
};

describe('Kiosk scan decision engine', () => {
  it('rejects an unknown barcode', () => {
    const result = decideKioskScan({
      ...baseInput,
      person: null,
    });

    expect(result.outcome).toBe('INVALID_ID');
  });

  it('rejects an inactive person', () => {
    const result = decideKioskScan({
      ...baseInput,
      person: { ...person, isActive: false },
    });

    expect(result.outcome).toBe('INACTIVE_ID');
  });

  it('welcomes a valid person in entry-only mode', () => {
    const result = decideKioskScan(baseInput);

    expect(result).toMatchObject({
      outcome: 'WELCOME',
      attendanceAction: 'ENTRY',
      person: {
        firstName: 'Aarav',
        department: 'Computer Engineering',
      },
    });
  });

  it('welcomes a person entering in entry-exit mode', () => {
    const result = decideKioskScan({
      ...baseInput,
      mode: 'ENTRY_EXIT',
      hasOpenVisit: false,
    });

    expect(result.outcome).toBe('WELCOME');
    expect(result.attendanceAction).toBe('ENTRY');
  });

  it('says goodbye when a person exits in entry-exit mode', () => {
    const result = decideKioskScan({
      ...baseInput,
      mode: 'ENTRY_EXIT',
      hasOpenVisit: true,
    });

    expect(result.outcome).toBe('GOODBYE');
    expect(result.attendanceAction).toBe('EXIT');
  });

  it('blocks duplicate entry-only scans within 10 minutes', () => {
    const result = decideKioskScan({
      ...baseInput,
      lastSuccessfulScanAtMs: 95_000,
      lastSuccessfulScanAction: 'ENTRY',
    });

    expect(result.outcome).toBe('ALREADY_LOGGED');
  });

  it('blocks duplicate entry-exit scans within 60 seconds', () => {
    const result = decideKioskScan({
      ...baseInput,
      mode: 'ENTRY_EXIT',
      lastSuccessfulScanAtMs: 95_000,
      lastSuccessfulScanAction: 'ENTRY',
    });

    expect(result.outcome).toBe('ALREADY_LOGGED');
  });

  it('allows an exit shortly after an entry', () => {
    const result = decideKioskScan({
      ...baseInput,
      mode: 'ENTRY_EXIT',
      hasOpenVisit: true,
      lastSuccessfulScanAtMs: 95_000,
      lastSuccessfulScanAction: 'ENTRY',
    });

    expect(result.outcome).toBe('GOODBYE');
    expect(result.attendanceAction).toBe('EXIT');
  });

  it('allows an entry exactly at the 10-minute duplicate boundary', () => {
    const result = decideKioskScan({
      ...baseInput,
      nowMs: 700_000,
      lastSuccessfulScanAtMs: 100_000,
      lastSuccessfulScanAction: 'ENTRY',
    });

    expect(result.outcome).toBe('WELCOME');
  });

  it('allows an entry exactly at the 60-second duplicate boundary', () => {
    const result = decideKioskScan({
      ...baseInput,
      mode: 'ENTRY_EXIT',
      nowMs: 160_000,
      lastSuccessfulScanAtMs: 100_000,
      lastSuccessfulScanAction: 'ENTRY',
    });

    expect(result.outcome).toBe('WELCOME');
  });
});
