import { describe, expect, it } from 'vitest';

import { CandidateOperationalAttendancePolicy } from '../../src/attendance/candidate-operational-policy.js';

import type { AttendancePolicyContext } from '../../src/attendance/policy.js';

type Visit = NonNullable<AttendancePolicyContext['latestVisit']>;

const identifier = 'XIE-POLICY-TEST';

const initialTime = '2026-12-13T04:00:00.000000Z';

const policy = new CandidateOperationalAttendancePolicy(() => 'Synthetic');

function context(overrides: Partial<AttendancePolicyContext> = {}): AttendancePolicyContext {
  return {
    request: {
      scanId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      barcode: identifier,
      scannedAt: initialTime,
    },
    receivedAt: '2026-12-13T05:00:00Z',
    settings: {
      scanMode: 'entry_only',
      duplicateWindowEntryOnlySeconds: 600,
      duplicateWindowEntryExitSeconds: 60,
      closeTime: '16:30',
    },
    person: {
      xieId: identifier,
      fullName: 'Synthetic Person',
      personType: 'student',
      department: 'CSE',
      year: 1,
      division: 'A',
      isActive: true,
    },
    latestVisit: null,
    openVisit: null,
    ...overrides,
  };
}

function visit(overrides: Partial<Visit> = {}): Visit {
  return {
    id: '1',
    entryAt: initialTime,
    exitAt: null,
    mode: 'entry_only',
    autoClosed: false,
    ...overrides,
  };
}

function at(
  scannedAt: string,
  overrides: Partial<AttendancePolicyContext> = {},
): AttendancePolicyContext {
  const base = context(overrides);

  return {
    ...base,
    request: {
      ...base.request,
      scannedAt,
    },
  };
}

function entryExit(
  scannedAt: string,
  overrides: Partial<AttendancePolicyContext> = {},
): AttendancePolicyContext {
  return at(scannedAt, {
    settings: {
      ...context().settings,
      scanMode: 'entry_exit',
    },
    ...overrides,
  });
}

describe('candidate operational attendance policy', () => {
  it('creates the first entry-only visit', () => {
    expect(policy.evaluate(context())).toEqual({
      mutation: {
        kind: 'entry',
        mode: 'entry_only',
      },
      response: {
        outcome: 'WELCOME',
        attendanceAction: 'ENTRY',
        person: {
          firstName: 'Synthetic',
          department: 'CSE',
        },
        scannedAt: initialTime,
      },
    });
  });

  it('suppresses a duplicate at the same instant', () => {
    const result = policy.evaluate(context({ latestVisit: visit() }));

    expect(result.mutation).toEqual({ kind: 'none' });
    expect(result.response.outcome).toBe('ALREADY_LOGGED');
  });

  it('suppresses an entry-only scan one microsecond before the boundary', () => {
    const result = policy.evaluate(
      at('2026-12-13T04:09:59.999999Z', {
        latestVisit: visit(),
      }),
    );

    expect(result.response.outcome).toBe('ALREADY_LOGGED');
  });

  it('allows entry at the exact entry-only boundary', () => {
    const result = policy.evaluate(
      at('2026-12-13T04:10:00.000000Z', {
        latestVisit: visit(),
      }),
    );

    expect(result.mutation).toEqual({
      kind: 'entry',
      mode: 'entry_only',
    });
  });

  it('allows entry after the duplicate boundary', () => {
    const result = policy.evaluate(
      at('2026-12-13T04:10:00.000001Z', {
        latestVisit: visit(),
      }),
    );

    expect(result.response.outcome).toBe('WELCOME');
  });

  it('creates an open entry-exit visit', () => {
    const result = policy.evaluate(entryExit(initialTime));

    expect(result.mutation).toEqual({
      kind: 'entry',
      mode: 'entry_exit',
    });
  });

  it('suppresses exit one microsecond before its boundary', () => {
    const open = visit({ mode: 'entry_exit' });

    const result = policy.evaluate(
      entryExit('2026-12-13T04:00:59.999999Z', {
        latestVisit: open,
        openVisit: open,
      }),
    );

    expect(result.mutation).toEqual({ kind: 'none' });
    expect(result.response.outcome).toBe('ALREADY_LOGGED');
  });

  it('records exit at the exact candidate boundary', () => {
    const open = visit({ mode: 'entry_exit' });

    const result = policy.evaluate(
      entryExit('2026-12-13T04:01:00Z', {
        latestVisit: open,
        openVisit: open,
      }),
    );

    expect(result.mutation).toEqual({
      kind: 'exit',
      visitId: '1',
    });

    expect(result.response.outcome).toBe('GOODBYE');
  });

  it('measures duplicate suppression from the completed exit', () => {
    const completed = visit({
      mode: 'entry_exit',
      exitAt: '2026-12-13T04:10:00Z',
    });

    const result = policy.evaluate(
      entryExit('2026-12-13T04:10:30Z', {
        latestVisit: completed,
      }),
    );

    expect(result.response.outcome).toBe('ALREADY_LOGGED');
  });

  it('permits re-entry after the completed exit boundary', () => {
    const completed = visit({
      mode: 'entry_exit',
      exitAt: '2026-12-13T04:10:00Z',
    });

    const result = policy.evaluate(
      entryExit('2026-12-13T04:11:00Z', {
        latestVisit: completed,
      }),
    );

    expect(result.response.outcome).toBe('WELCOME');
  });

  it('does not treat an automatically closed visit as open', () => {
    const closed = visit({
      mode: 'entry_exit',
      autoClosed: true,
    });

    const result = policy.evaluate(
      entryExit('2026-12-13T04:30:00Z', {
        latestVisit: closed,
      }),
    );

    expect(result.mutation).toEqual({
      kind: 'entry',
      mode: 'entry_exit',
    });
  });

  it('rejects an out-of-order scan', () => {
    expect(() =>
      policy.evaluate(
        at('2026-12-13T03:59:59.999999Z', {
          latestVisit: visit(),
        }),
      ),
    ).toThrow('OUT_OF_ORDER_SCAN');
  });

  it('rejects a scan preceding a committed exit', () => {
    expect(() =>
      policy.evaluate(
        entryExit('2026-12-13T04:05:00Z', {
          latestVisit: visit({
            mode: 'entry_exit',
            exitAt: '2026-12-13T04:10:00Z',
          }),
        }),
      ),
    ).toThrow('OUT_OF_ORDER_SCAN');
  });

  it('does not silently resolve an attendance mode transition', () => {
    expect(() =>
      policy.evaluate(
        context({
          openVisit: visit({ mode: 'entry_exit' }),
        }),
      ),
    ).toThrow('ATTENDANCE_MODE_TRANSITION_REQUIRED');
  });

  it('rejects a missing person context', () => {
    expect(() => policy.evaluate(context({ person: null }))).toThrow('INVALID_ATTENDANCE_CONTEXT');
  });

  it('rejects an inactive person context', () => {
    const base = context();

    if (base.person === null) {
      throw new Error('INVALID_TEST_FIXTURE');
    }

    expect(() =>
      policy.evaluate({
        ...base,
        person: {
          ...base.person,
          isActive: false,
        },
      }),
    ).toThrow('INVALID_ATTENDANCE_CONTEXT');
  });

  it('preserves the original scan timestamp', () => {
    const timestamp = '2026-12-13T04:00:00.123456Z';

    const result = policy.evaluate(at(timestamp));

    expect(result.response.scannedAt).toBe(timestamp);
  });

  it('rejects unsupported timestamp precision', () => {
    expect(() => policy.evaluate(at('2026-12-13T04:00:00.1234567Z'))).toThrow(
      'INVALID_ATTENDANCE_CONTEXT',
    );
  });

  it('uses the configured duplicate window', () => {
    const result = policy.evaluate(
      at('2026-12-13T04:00:05Z', {
        settings: {
          ...context().settings,
          duplicateWindowEntryOnlySeconds: 5,
        },
        latestVisit: visit(),
      }),
    );

    expect(result.response.outcome).toBe('WELCOME');
  });
});

describe('candidate context consistency', () => {
  it('rejects an entry-only visit presented as open', () => {
    expect(() =>
      policy.evaluate(
        entryExit(initialTime, {
          openVisit: visit(),
        }),
      ),
    ).toThrow('INVALID_ATTENDANCE_CONTEXT');
  });

  it('rejects a completed visit presented as open', () => {
    expect(() =>
      policy.evaluate(
        entryExit(initialTime, {
          openVisit: visit({
            mode: 'entry_exit',
            exitAt: initialTime,
          }),
        }),
      ),
    ).toThrow('INVALID_ATTENDANCE_CONTEXT');
  });

  it('rejects an automatically closed visit presented as open', () => {
    expect(() =>
      policy.evaluate(
        entryExit(initialTime, {
          openVisit: visit({
            mode: 'entry_exit',
            autoClosed: true,
          }),
        }),
      ),
    ).toThrow('INVALID_ATTENDANCE_CONTEXT');
  });

  it('rejects a historical exit preceding its entry', () => {
    expect(() =>
      policy.evaluate(
        entryExit(initialTime, {
          latestVisit: visit({
            mode: 'entry_exit',
            exitAt: '2026-12-13T03:59:59Z',
          }),
        }),
      ),
    ).toThrow('INVALID_ATTENDANCE_CONTEXT');
  });

  it('rejects a person belonging to another identifier', () => {
    const base = context();

    if (base.person === null) {
      throw new Error('INVALID_TEST_FIXTURE');
    }

    expect(() =>
      policy.evaluate({
        ...base,
        person: {
          ...base.person,
          xieId: 'DIFFERENT-PERSON',
        },
      }),
    ).toThrow('INVALID_ATTENDANCE_CONTEXT');
  });
});
