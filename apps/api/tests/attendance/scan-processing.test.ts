import { CandidateOperationalAttendancePolicy } from '../../src/attendance/candidate-operational-policy.js';

import { IdentifierAttendancePolicy } from '../../src/attendance/identifier-policy.js';

import { describe, expect, it, vi } from 'vitest';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

import {
  AttendanceScanProcessingService,
  type AttendanceTransactionRunner,
} from '../../src/attendance/scan-processing.service.js';

import { UnapprovedAttendancePolicy, type AttendancePolicy } from '../../src/attendance/policy.js';

import { fingerprintScan } from '../../src/attendance/scan-fingerprint.js';

const deviceId = '12345678-1234-4234-8234-123456789abc';

const timestamp = '2026-12-13T04:00:00.123456Z';

const request = {
  scanId: '87654321-1234-4234-8234-123456789abc',
  barcode: 'TEST-001',
  scannedAt: timestamp,
};

const input = {
  deviceId,
  credentialHash: 'a'.repeat(64),
  request,
  receivedAt: timestamp,
};

const response = {
  outcome: 'WELCOME' as const,
  attendanceAction: 'ENTRY' as const,
  person: {
    firstName: 'Test',
    department: 'Engineering',
  },
  scannedAt: timestamp,
};

const device = {
  id: deviceId,
  is_active: true,
};

const person = {
  xie_id: 'TEST-001',
  full_name: 'Test Student',
  person_type: 'student',
  department: 'Engineering',
  year: 1,
  division: 'A',
  is_active: true,
};

const settings = [
  { key: 'scan_mode', value: 'entry_only' },
  { key: 'duplicate_window_entry_only', value: 600 },
  { key: 'duplicate_window_entry_exit', value: 60 },
  { key: 'close_time', value: '16:30' },
];

const visit = {
  id: '1',
  entry_at: timestamp,
  exit_at: null,
  mode: 'entry_only',
  auto_closed: false,
};

function rows(values: unknown[] = [], rowCount = values.length) {
  return { rows: values, rowCount };
}

function fixture() {
  const query = vi.fn().mockRejectedValue(new Error('UNEXPECTED_DATABASE_QUERY'));

  const transactionDatabase = {
    query,
  } as unknown as DatabaseQueryable;

  const transaction = vi.fn(async (operation: (database: DatabaseQueryable) => Promise<unknown>) =>
    operation(transactionDatabase),
  );

  const database = {
    transaction,
  } as unknown as AttendanceTransactionRunner;

  const evaluate = vi.fn<AttendancePolicy['evaluate']>();

  evaluate.mockReturnValue({
    mutation: {
      kind: 'entry',
      mode: 'entry_only',
    },
    response,
  });

  const policy: AttendancePolicy = { evaluate };

  const clock = {
    now: vi.fn().mockReturnValue(timestamp),
  };

  const service = new AttendanceScanProcessingService(database, policy, clock);

  function prepareNewScan() {
    query
      .mockResolvedValueOnce(rows([device]))
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows([person]))
      .mockResolvedValueOnce(rows(settings))
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows());
  }

  return {
    query,
    transaction,
    database,
    evaluate,
    clock,
    service,
    prepareNewScan,
  };
}

describe('atomic attendance scan processing', () => {
  it('rejects an invalid credential before replay lookup', async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce(rows());

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'unauthenticated',
    });

    expect(f.query).toHaveBeenCalledTimes(1);

    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('AND token_hash = $2'), [
      deviceId,
      input.credentialHash,
    ]);

    expect(f.evaluate).not.toHaveBeenCalled();
  });

  it('returns stored results without reevaluating policy', async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce(rows([device])).mockResolvedValueOnce(
      rows([
        {
          request_hash: fingerprintScan(request),
          http_status: 200,
          response,
        },
      ]),
    );

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'replay',
      status: 200,
      response,
    });

    expect(f.query).toHaveBeenCalledTimes(2);
    expect(f.evaluate).not.toHaveBeenCalled();
    expect(f.clock.now).not.toHaveBeenCalled();
  });

  it('rejects conflicting reuse without attendance mutation', async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce(rows([device])).mockResolvedValueOnce(
      rows([
        {
          request_hash: 'b'.repeat(64),
          http_status: 200,
          response,
        },
      ]),
    );

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'conflict',
    });

    expect(f.query).toHaveBeenCalledTimes(2);
    expect(f.evaluate).not.toHaveBeenCalled();
  });

  it('processes attendance and idempotency in one transaction', async () => {
    const f = fixture();

    f.prepareNewScan();

    f.query.mockResolvedValueOnce(rows([visit])).mockResolvedValueOnce(rows([], 1));

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response,
    });

    expect(f.transaction).toHaveBeenCalledTimes(1);
    expect(f.query).toHaveBeenCalledTimes(8);

    expect(f.query.mock.calls[0]?.[0]).toContain('public.kiosk_devices');

    expect(f.query.mock.calls[1]?.[0]).toContain('public.kiosk_scan_requests');

    expect(f.query.mock.calls[2]?.[0]).toContain('FOR UPDATE');

    expect(f.query.mock.calls[6]?.[0]).toContain('INSERT INTO public.visits');

    expect(f.query.mock.calls[7]?.[0]).toContain('INSERT INTO public.kiosk_scan_requests');
  });

  it('does not persist a result when attendance insertion fails', async () => {
    const f = fixture();

    f.prepareNewScan();

    f.query.mockRejectedValueOnce(new Error('SIMULATED_ATTENDANCE_INSERT_FAILURE'));

    await expect(f.service.process(input)).rejects.toThrow('SIMULATED_ATTENDANCE_INSERT_FAILURE');

    expect(f.query).toHaveBeenCalledTimes(7);
    expect(f.clock.now).not.toHaveBeenCalled();
  });

  it('propagates idempotency persistence failure', async () => {
    const f = fixture();

    f.prepareNewScan();

    f.query
      .mockResolvedValueOnce(rows([visit]))
      .mockRejectedValueOnce(new Error('SIMULATED_IDEMPOTENCY_FAILURE'));

    await expect(f.service.process(input)).rejects.toThrow('SIMULATED_IDEMPOTENCY_FAILURE');

    expect(f.query).toHaveBeenCalledTimes(8);
  });

  it('rejects an entry response without an entry mutation', async () => {
    const f = fixture();

    f.prepareNewScan();

    f.evaluate.mockReturnValue({
      mutation: { kind: 'none' },
      response,
    });

    await expect(f.service.process(input)).rejects.toThrow('ATTENDANCE_RESPONSE_MUTATION_MISMATCH');

    expect(f.query).toHaveBeenCalledTimes(6);
  });

  it('rejects an entry mutation in the wrong operating mode', async () => {
    const f = fixture();

    f.prepareNewScan();

    f.evaluate.mockReturnValue({
      mutation: {
        kind: 'entry',
        mode: 'entry_exit',
      },
      response,
    });

    await expect(f.service.process(input)).rejects.toThrow('ATTENDANCE_INVALID_ENTRY_DECISION');

    expect(f.query).toHaveBeenCalledTimes(6);
  });

  it('rejects entry for an unknown person', async () => {
    const f = fixture();

    f.query
      .mockResolvedValueOnce(rows([device]))
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows(settings));

    await expect(f.service.process(input)).rejects.toThrow('ATTENDANCE_INVALID_ENTRY_DECISION');

    expect(f.query).toHaveBeenCalledTimes(4);
  });

  it('does not execute unapproved attendance policy', async () => {
    const f = fixture();

    f.prepareNewScan();

    const service = new AttendanceScanProcessingService(
      f.database,
      new UnapprovedAttendancePolicy(),
    );

    await expect(service.process(input)).rejects.toThrow('ATTENDANCE_POLICY_NOT_APPROVED');

    expect(f.query).toHaveBeenCalledTimes(6);
  });

  it('rejects malformed credential hashes before transactions', async () => {
    const f = fixture();

    await expect(
      f.service.process({
        ...input,
        credentialHash: 'invalid',
      }),
    ).rejects.toThrow('ATTENDANCE_INVALID_CREDENTIAL_HASH');

    expect(f.transaction).not.toHaveBeenCalled();
  });

  it('rejects unsupported timestamp precision before transactions', async () => {
    const f = fixture();

    await expect(
      f.service.process({
        ...input,
        request: {
          ...request,
          scannedAt: '2026-12-13T04:00:00.1234567Z',
        },
      }),
    ).rejects.toThrow('ATTENDANCE_TIMESTAMP_PRECISION_UNSUPPORTED');

    expect(f.transaction).not.toHaveBeenCalled();
  });
});

describe('identifier policy integration', () => {
  it('persists unknown identifier outcomes without attendance mutation', async () => {
    const f = fixture();

    const service = new AttendanceScanProcessingService(
      f.database,
      new IdentifierAttendancePolicy({
        evaluate: f.evaluate,
      }),
      f.clock,
    );

    f.query
      .mockResolvedValueOnce(rows([device]))
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows(settings))
      .mockResolvedValueOnce(rows([], 1));

    await expect(service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response: {
        outcome: 'INVALID_ID',
        scannedAt: timestamp,
      },
    });

    expect(f.evaluate).not.toHaveBeenCalled();
    expect(f.query).toHaveBeenCalledTimes(5);

    expect(f.query.mock.calls[4]?.[0]).toContain('INSERT INTO public.kiosk_scan_requests');

    expect(
      f.query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO public.visits')),
    ).toBe(false);
  });

  it('persists inactive identifier outcomes without exposing person details', async () => {
    const f = fixture();

    const service = new AttendanceScanProcessingService(
      f.database,
      new IdentifierAttendancePolicy({
        evaluate: f.evaluate,
      }),
      f.clock,
    );

    f.query
      .mockResolvedValueOnce(rows([device]))
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(
        rows([
          {
            ...person,
            is_active: false,
          },
        ]),
      )
      .mockResolvedValueOnce(rows(settings))
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows([], 1));

    await expect(service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response: {
        outcome: 'INACTIVE_ID',
        scannedAt: timestamp,
      },
    });

    expect(f.evaluate).not.toHaveBeenCalled();
    expect(f.query).toHaveBeenCalledTimes(7);

    expect(f.query.mock.calls[6]?.[0]).toContain('INSERT INTO public.kiosk_scan_requests');
  });

  it('delegates active person decisions to the operational policy', async () => {
    const f = fixture();

    const service = new AttendanceScanProcessingService(
      f.database,
      new IdentifierAttendancePolicy({
        evaluate: f.evaluate,
      }),
      f.clock,
    );

    f.prepareNewScan();

    f.query.mockResolvedValueOnce(rows([visit])).mockResolvedValueOnce(rows([], 1));

    await expect(service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response,
    });

    expect(f.evaluate).toHaveBeenCalledTimes(1);
  });

  it('does not enable unapproved active person mutations', async () => {
    const f = fixture();

    const service = new AttendanceScanProcessingService(
      f.database,
      new IdentifierAttendancePolicy(new UnapprovedAttendancePolicy()),
      f.clock,
    );

    f.prepareNewScan();

    await expect(service.process(input)).rejects.toThrow('ATTENDANCE_POLICY_NOT_APPROVED');

    expect(f.query).toHaveBeenCalledTimes(6);
  });
});

describe('candidate policy service integration', () => {
  function candidateFixture() {
    const f = fixture();

    const resolveName = vi.fn().mockReturnValue('Test');

    const policy = new IdentifierAttendancePolicy(
      new CandidateOperationalAttendancePolicy(resolveName),
    );

    const service = new AttendanceScanProcessingService(f.database, policy, f.clock);

    function prepareHistory(
      latest: unknown[] = [],
      open: unknown[] = [],
      operatingMode: 'entry_only' | 'entry_exit' = 'entry_only',
    ) {
      const operatingSettings = settings.map((setting) =>
        setting.key === 'scan_mode' ? { ...setting, value: operatingMode } : setting,
      );

      f.query
        .mockResolvedValueOnce(rows([device]))
        .mockResolvedValueOnce(rows())
        .mockResolvedValueOnce(rows([person]))
        .mockResolvedValueOnce(rows(operatingSettings))
        .mockResolvedValueOnce(rows(latest))
        .mockResolvedValueOnce(rows(open));
    }

    function assertNoVisitMutation() {
      expect(
        f.query.mock.calls.some(([sql]) =>
          /(?:INSERT\\s+INTO|UPDATE)\\s+public\\.visits\\b/i.test(String(sql)),
        ),
      ).toBe(false);
    }

    return {
      ...f,
      service,
      resolveName,
      prepareHistory,
      assertNoVisitMutation,
    };
  }

  it('commits the candidate first entry and response', async () => {
    const f = candidateFixture();

    f.prepareHistory();

    f.query.mockResolvedValueOnce(rows([visit])).mockResolvedValueOnce(rows([], 1));

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response,
    });

    expect(f.transaction).toHaveBeenCalledTimes(1);
    expect(f.query).toHaveBeenCalledTimes(8);
    expect(f.resolveName).toHaveBeenCalledTimes(1);

    expect(f.query.mock.calls[6]?.[0]).toContain('INSERT INTO public.visits');

    expect(f.query.mock.calls[7]?.[0]).toContain('INSERT INTO public.kiosk_scan_requests');
  });

  it('persists duplicate suppression without inserting another visit', async () => {
    const f = candidateFixture();

    f.prepareHistory([visit]);

    f.query.mockResolvedValueOnce(rows([], 1));

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response: {
        outcome: 'ALREADY_LOGGED',
        person: response.person,
        scannedAt: timestamp,
      },
    });

    expect(f.query).toHaveBeenCalledTimes(7);
    f.assertNoVisitMutation();

    expect(f.query.mock.calls[6]?.[0]).toContain('INSERT INTO public.kiosk_scan_requests');
  });

  it('allows entry at the exact entry-only duplicate boundary', async () => {
    const f = candidateFixture();

    f.prepareHistory([
      {
        ...visit,
        entry_at: '2026-12-13T03:50:00.123456Z',
      },
    ]);

    f.query.mockResolvedValueOnce(rows([visit])).mockResolvedValueOnce(rows([], 1));

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response,
    });

    expect(f.query).toHaveBeenCalledTimes(8);
  });

  it('commits an entry-exit mode entry', async () => {
    const f = candidateFixture();

    f.prepareHistory([], [], 'entry_exit');

    f.query
      .mockResolvedValueOnce(rows([{ ...visit, mode: 'entry_exit' }]))
      .mockResolvedValueOnce(rows([], 1));

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response,
    });

    expect(f.query).toHaveBeenCalledTimes(8);
  });

  it('suppresses an early exit without updating the open visit', async () => {
    const f = candidateFixture();

    const open = {
      ...visit,
      mode: 'entry_exit',
      entry_at: '2026-12-13T03:59:00.123457Z',
    };

    f.prepareHistory([open], [open], 'entry_exit');

    f.query.mockResolvedValueOnce(rows([], 1));

    await expect(f.service.process(input)).resolves.toMatchObject({
      kind: 'processed',
      status: 200,
      response: {
        outcome: 'ALREADY_LOGGED',
        scannedAt: timestamp,
      },
    });

    expect(f.query).toHaveBeenCalledTimes(7);
    f.assertNoVisitMutation();
  });

  it('commits an exit at the exact candidate boundary', async () => {
    const f = candidateFixture();

    const open = {
      ...visit,
      mode: 'entry_exit',
      entry_at: '2026-12-13T03:59:00.123456Z',
    };

    f.prepareHistory([open], [open], 'entry_exit');

    f.query
      .mockResolvedValueOnce(rows([{ ...open, exit_at: timestamp }]))
      .mockResolvedValueOnce(rows([], 1));

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response: {
        outcome: 'GOODBYE',
        attendanceAction: 'EXIT',
        person: response.person,
        scannedAt: timestamp,
      },
    });

    expect(f.query).toHaveBeenCalledTimes(8);

    expect(f.query.mock.calls[6]?.[0]).toContain('UPDATE public.visits');

    expect(f.query.mock.calls[7]?.[0]).toContain('INSERT INTO public.kiosk_scan_requests');
  });

  it('rejects out-of-order scans before any persistence', async () => {
    const f = candidateFixture();

    f.prepareHistory([
      {
        ...visit,
        entry_at: '2026-12-13T04:00:00.123457Z',
      },
    ]);

    await expect(f.service.process(input)).rejects.toThrow('OUT_OF_ORDER_SCAN');

    expect(f.query).toHaveBeenCalledTimes(6);
    expect(f.clock.now).not.toHaveBeenCalled();
    f.assertNoVisitMutation();
  });

  it('blocks unresolved mode transitions without persistence', async () => {
    const f = candidateFixture();

    const open = {
      ...visit,
      mode: 'entry_exit',
    };

    f.prepareHistory([open], [open]);

    await expect(f.service.process(input)).rejects.toThrow('ATTENDANCE_MODE_TRANSITION_REQUIRED');

    expect(f.query).toHaveBeenCalledTimes(6);
    expect(f.clock.now).not.toHaveBeenCalled();
    f.assertNoVisitMutation();
  });

  it('replays a stored response without evaluating the candidate', async () => {
    const f = candidateFixture();

    f.query.mockResolvedValueOnce(rows([device])).mockResolvedValueOnce(
      rows([
        {
          request_hash: fingerprintScan(request),
          http_status: 200,
          response,
        },
      ]),
    );

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'replay',
      status: 200,
      response,
    });

    expect(f.query).toHaveBeenCalledTimes(2);
    expect(f.resolveName).not.toHaveBeenCalled();
    f.assertNoVisitMutation();
  });

  it('does not expose unknown identifiers to the candidate policy', async () => {
    const f = candidateFixture();

    f.query
      .mockResolvedValueOnce(rows([device]))
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows(settings))
      .mockResolvedValueOnce(rows([], 1));

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response: {
        outcome: 'INVALID_ID',
        scannedAt: timestamp,
      },
    });

    expect(f.resolveName).not.toHaveBeenCalled();
    expect(f.query).toHaveBeenCalledTimes(5);
    f.assertNoVisitMutation();
  });

  it('does not expose inactive identifiers to the candidate policy', async () => {
    const f = candidateFixture();

    f.query
      .mockResolvedValueOnce(rows([device]))
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows([{ ...person, is_active: false }]))
      .mockResolvedValueOnce(rows(settings))
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows())
      .mockResolvedValueOnce(rows([], 1));

    await expect(f.service.process(input)).resolves.toEqual({
      kind: 'processed',
      status: 200,
      response: {
        outcome: 'INACTIVE_ID',
        scannedAt: timestamp,
      },
    });

    expect(f.resolveName).not.toHaveBeenCalled();
    expect(f.query).toHaveBeenCalledTimes(7);
    f.assertNoVisitMutation();
  });
});
