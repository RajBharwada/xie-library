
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

const settings = {
  scanMode: 'entry_only' as const,
  duplicateWindowEntryOnlySeconds: 600,
  duplicateWindowEntryExitSeconds: 60,
  closeTime: '16:30',
};

const baseInput: KioskScanDecisionInput = {
  person,
  settings,
  hasOpenVisit: false,
  lastSuccessfulScanAtMs: null,
  nowMs: 100_000,
};

describe('Kiosk scan decision engine', () => {
  it('rejects an unknown barcode', () => {
    expect(
      decideKioskScan({ ...baseInput, person: null }).outcome,
    ).toBe('INVALID_ID');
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
    });
  });

  it('welcomes a person entering in entry-exit mode', () => {
    const result = decideKioskScan({
      ...baseInput,
      settings: { ...settings, scanMode: 'entry_exit' },
    });

    expect(result.outcome).toBe('WELCOME');
    expect(result.attendanceAction).toBe('ENTRY');
  });

  it('says goodbye when a person exits in entry-exit mode', () => {
    const result = decideKioskScan({
      ...baseInput,
      settings: { ...settings, scanMode: 'entry_exit' },
      hasOpenVisit: true,
    });

    expect(result.outcome).toBe('GOODBYE');
    expect(result.attendanceAction).toBe('EXIT');
  });

  it('blocks entry-only scans within 600 seconds', () => {
    const result = decideKioskScan({
      ...baseInput,
      lastSuccessfulScanAtMs: 95_000,
    });

    expect(result.outcome).toBe('ALREADY_LOGGED');
  });

  it('blocks entry-exit scans within 60 seconds', () => {
    const result = decideKioskScan({
      ...baseInput,
      settings: { ...settings, scanMode: 'entry_exit' },
      lastSuccessfulScanAtMs: 95_000,
    });

    expect(result.outcome).toBe('ALREADY_LOGGED');
  });

  it('blocks an EXIT shortly after a successful ENTRY', () => {
    const result = decideKioskScan({
      ...baseInput,
      settings: { ...settings, scanMode: 'entry_exit' },
      hasOpenVisit: true,
      lastSuccessfulScanAtMs: 95_000,
    });

    expect(result.outcome).toBe('ALREADY_LOGGED');
  });

  it('blocks an ENTRY shortly after a successful EXIT', () => {
    const result = decideKioskScan({
      ...baseInput,
      settings: { ...settings, scanMode: 'entry_exit' },
      hasOpenVisit: false,
      lastSuccessfulScanAtMs: 95_000,
    });

    expect(result.outcome).toBe('ALREADY_LOGGED');
  });

  it('allows an entry exactly at the 600-second boundary', () => {
    const result = decideKioskScan({
      ...baseInput,
      nowMs: 700_000,
      lastSuccessfulScanAtMs: 100_000,
    });

    expect(result.outcome).toBe('WELCOME');
  });

  it('allows an entry exactly at the 60-second boundary', () => {
    const result = decideKioskScan({
      ...baseInput,
      settings: { ...settings, scanMode: 'entry_exit' },
      nowMs: 160_000,
      lastSuccessfulScanAtMs: 100_000,
    });

    expect(result.outcome).toBe('WELCOME');
  });

  it('uses configured duplicate windows rather than hardcoded values', () => {
    const result = decideKioskScan({
      ...baseInput,
      settings: {
        ...settings,
        duplicateWindowEntryOnlySeconds: 30,
      },
      nowMs: 60_000,
      lastSuccessfulScanAtMs: 20_000,
    });

    expect(result.outcome).toBe('WELCOME');
  });

  it('does not treat a future successful-event timestamp as a duplicate', () => {
    const result = decideKioskScan({
      ...baseInput,
      lastSuccessfulScanAtMs: 110_000,
    });

    expect(result.outcome).toBe('WELCOME');
  });
});
