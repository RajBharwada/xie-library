import { describe, expect, it } from 'vitest';

import { IdentifierAttendancePolicy } from '../../src/attendance/identifier-policy.js';

import {
  AttendancePolicyUnavailableError,
  UnapprovedAttendancePolicy,
  type AttendancePolicyContext,
} from '../../src/attendance/policy.js';

const policy = new IdentifierAttendancePolicy(new UnapprovedAttendancePolicy());

const context: AttendancePolicyContext = {
  request: {
    scanId: '20000000-0000-4000-8000-000000000001',
    barcode: 'XIE12345',
    scannedAt: '2026-12-13T07:00:00.123456Z',
  },
  settings: {
    scanMode: 'entry_only',
    duplicateWindowEntryOnly: 600,
    duplicateWindowEntryExit: 60,
    closeTime: '16:30',
  },
  person: null,
  latestVisit: null,
  openVisit: null,
  receivedAt: '2026-12-13T07:01:00Z',
};

describe('production attendance policy boundary', () => {
  it('returns a privacy-preserving invalid identifier response', () => {
    expect(policy.evaluate(context)).toEqual({
      mutation: {
        kind: 'none',
      },
      response: {
        outcome: 'INVALID_ID',
        scannedAt: context.request.scannedAt,
      },
    });
  });

  it('returns a privacy-preserving inactive identifier response', () => {
    const result = policy.evaluate({
      ...context,
      person: {
        xieId: 'TEST-001',
        fullName: 'Test Student',
        personType: 'student',
        department: 'Engineering',
        year: 1,
        division: 'A',
        isActive: false,
      },
    });

    expect(result).toEqual({
      mutation: {
        kind: 'none',
      },
      response: {
        outcome: 'INACTIVE_ID',
        scannedAt: context.request.scannedAt,
      },
    });
  });

  it.each(['entry_only', 'entry_exit'] as const)(
    'blocks unapproved active-person decisions in %s mode',
    (scanMode) => {
      expect(() =>
        policy.evaluate({
          ...context,
          settings: {
            ...context.settings,
            scanMode,
          },
          person: {
            xieId: 'TEST-001',
            fullName: 'Test Student',
            personType: 'student',
            department: 'Engineering',
            year: 1,
            division: 'A',
            isActive: true,
          },
        }),
      ).toThrow(AttendancePolicyUnavailableError);
    },
  );
});
