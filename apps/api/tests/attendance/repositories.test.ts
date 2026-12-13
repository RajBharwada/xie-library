import { describe, expect, it, vi } from 'vitest';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

import { createAttendanceRepositories } from '../../src/attendance/repositories/index.js';

import { fingerprintScan } from '../../src/attendance/scan-fingerprint.js';

function fixture(rows: unknown[] = [], rowCount = rows.length) {
  const query = vi.fn().mockResolvedValue({
    rows,
    rowCount,
  });

  const database = {
    query,
  } as unknown as DatabaseQueryable;

  return {
    query,
    repositories: createAttendanceRepositories(database),
  };
}

const deviceId = '12345678-1234-4234-8234-123456789abc';

const request = {
  scanId: '87654321-1234-4234-8234-123456789abc',
  barcode: 'TEST-001',
  scannedAt: '2026-12-13T04:00:00.123456Z',
};

const person = {
  xieId: 'TEST-001',
  fullName: 'Test Student',
  personType: 'student' as const,
  department: 'Engineering',
  year: 1,
  division: 'A',
  isActive: true,
};

const personRow = {
  xie_id: person.xieId,
  full_name: person.fullName,
  person_type: person.personType,
  department: person.department,
  year: person.year,
  division: person.division,
  is_active: person.isActive,
};

const visitRow = {
  id: '1',
  entry_at: request.scannedAt,
  exit_at: null,
  mode: 'entry_exit',
  auto_closed: false,
};

const settingsRows = [
  { key: 'scan_mode', value: 'entry_only' },
  { key: 'duplicate_window_entry_only', value: 600 },
  { key: 'duplicate_window_entry_exit', value: 60 },
  { key: 'close_time', value: '16:30' },
];

const response = {
  outcome: 'WELCOME' as const,
  attendanceAction: 'ENTRY' as const,
  person: {
    firstName: 'Test',
    department: 'Engineering',
  },
  scannedAt: request.scannedAt,
};

describe('attendance settings repository', () => {
  it('loads canonical settings', async () => {
    const { repositories } = fixture(settingsRows);

    await expect(repositories.settings.read()).resolves.toEqual({
      scanMode: 'entry_only',
      duplicateWindowEntryOnlySeconds: 600,
      duplicateWindowEntryExitSeconds: 60,
      closeTime: '16:30',
    });
  });

  it('rejects missing settings', async () => {
    const { repositories } = fixture(settingsRows.slice(1));

    await expect(repositories.settings.read()).rejects.toThrow('ATTENDANCE_SETTINGS_INCOMPLETE');
  });

  it('rejects duplicate settings', async () => {
    const { repositories } = fixture([...settingsRows, settingsRows[0]]);

    await expect(repositories.settings.read()).rejects.toThrow('ATTENDANCE_SETTINGS_DUPLICATE_KEY');
  });

  it('rejects invalid configuration', async () => {
    const { repositories } = fixture([
      ...settingsRows.slice(0, 3),
      { key: 'close_time', value: '25:00' },
    ]);

    await expect(repositories.settings.read()).rejects.toThrow('ATTENDANCE_SETTINGS_INVALID');
  });
});

describe('attendance person repository', () => {
  it('returns null for an unknown person', async () => {
    const { repositories } = fixture();

    await expect(repositories.people.findAndLock(person.xieId)).resolves.toBeNull();
  });

  it('locks and maps a student record', async () => {
    const { query, repositories } = fixture([personRow]);

    await expect(repositories.people.findAndLock(person.xieId)).resolves.toEqual(person);

    expect(query).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE'), [person.xieId]);
  });

  it('maps faculty without academic fields', async () => {
    const { repositories } = fixture([
      {
        ...personRow,
        person_type: 'faculty',
        year: null,
        division: null,
      },
    ]);

    await expect(repositories.people.findAndLock(person.xieId)).resolves.toMatchObject({
      personType: 'faculty',
      year: null,
      division: null,
    });
  });

  it('preserves inactive status', async () => {
    const { repositories } = fixture([
      {
        ...personRow,
        is_active: false,
      },
    ]);

    await expect(repositories.people.findAndLock(person.xieId)).resolves.toMatchObject({
      isActive: false,
    });
  });

  it('rejects invalid faculty classification', async () => {
    const { repositories } = fixture([
      {
        ...personRow,
        person_type: 'faculty',
      },
    ]);

    await expect(repositories.people.findAndLock(person.xieId)).rejects.toThrow();
  });
});

describe('attendance device locking', () => {
  it('locks an active device', async () => {
    const { query, repositories } = fixture([
      {
        id: deviceId,
        is_active: true,
      },
    ]);

    await expect(repositories.devices.lockActiveDevice(deviceId)).resolves.toBe(true);

    expect(query).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE'), [deviceId]);
  });

  it('rejects inactive devices', async () => {
    const { repositories } = fixture([
      {
        id: deviceId,
        is_active: false,
      },
    ]);

    await expect(repositories.devices.lockActiveDevice(deviceId)).resolves.toBe(false);
  });

  it('rejects missing devices', async () => {
    const { repositories } = fixture();

    await expect(repositories.devices.lockActiveDevice(deviceId)).resolves.toBe(false);
  });
});

describe('attendance visit repository', () => {
  it('returns null when no visit exists', async () => {
    const { repositories } = fixture();

    await expect(repositories.visits.findLatest(person.xieId)).resolves.toBeNull();
  });

  it('preserves microsecond timestamp precision', async () => {
    const { repositories } = fixture([visitRow]);

    await expect(repositories.visits.findOpen(person.xieId)).resolves.toMatchObject({
      entryAt: request.scannedAt,
      exitAt: null,
    });
  });

  it('rejects multiple open visits', async () => {
    const { repositories } = fixture([visitRow, { ...visitRow, id: '2' }]);

    await expect(repositories.visits.findOpen(person.xieId)).rejects.toThrow(
      'ATTENDANCE_MULTIPLE_OPEN_VISITS',
    );
  });

  it('preserves historical academic snapshots', async () => {
    const { query, repositories } = fixture([visitRow]);

    await repositories.visits.insertEntry(person, request.scannedAt, 'entry_exit');

    expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO public.visits'), [
      person.xieId,
      request.scannedAt,
      'entry_exit',
      person.personType,
      person.department,
      person.year,
      person.division,
    ]);
  });

  it('rejects inactive entry before executing SQL', async () => {
    const { query, repositories } = fixture();

    await expect(
      repositories.visits.insertEntry(
        { ...person, isActive: false },
        request.scannedAt,
        'entry_exit',
      ),
    ).rejects.toThrow('ATTENDANCE_PERSON_INACTIVE');

    expect(query).not.toHaveBeenCalled();
  });

  it('rejects unsupported database timestamp precision', async () => {
    const { query, repositories } = fixture();

    await expect(
      repositories.visits.insertEntry(person, '2026-12-13T04:00:00.1234567Z', 'entry_exit'),
    ).rejects.toThrow('ATTENDANCE_TIMESTAMP_PRECISION_UNSUPPORTED');

    expect(query).not.toHaveBeenCalled();
  });

  it('rejects unsuccessful exit updates', async () => {
    const { repositories } = fixture();

    await expect(
      repositories.visits.recordExit(person.xieId, '1', request.scannedAt),
    ).rejects.toThrow('ATTENDANCE_EXIT_UPDATE_FAILED');
  });

  it('records an exit against the specified person and visit', async () => {
    const { query, repositories } = fixture([
      {
        ...visitRow,
        exit_at: request.scannedAt,
      },
    ]);

    await repositories.visits.recordExit(person.xieId, '1', request.scannedAt);

    expect(query).toHaveBeenCalledWith(expect.stringContaining('AND xie_id = $2'), [
      '1',
      person.xieId,
      request.scannedAt,
    ]);
  });

  it('preserves null exit during automatic closure', async () => {
    const { repositories } = fixture([
      {
        ...visitRow,
        auto_closed: true,
      },
    ]);

    await expect(repositories.visits.closeAutomatically(person.xieId, '1')).resolves.toMatchObject({
      exitAt: null,
      autoClosed: true,
    });
  });
});

describe('attendance scan idempotency repository', () => {
  it('returns missing for an unseen request', async () => {
    const { repositories } = fixture();

    await expect(repositories.requests.find(deviceId, request)).resolves.toEqual({
      kind: 'missing',
    });
  });

  it('replays a matching stored response', async () => {
    const { query, repositories } = fixture([
      {
        request_hash: fingerprintScan(request),
        http_status: 200,
        response,
      },
    ]);

    await expect(repositories.requests.find(deviceId, request)).resolves.toEqual({
      kind: 'replay',
      status: 200,
      response,
    });

    expect(query).toHaveBeenCalledWith(expect.stringContaining('device_id = $1::uuid'), [
      deviceId,
      request.scanId,
    ]);
  });

  it('rejects conflicting payload reuse', async () => {
    const { repositories } = fixture([
      {
        request_hash: 'a'.repeat(64),
        http_status: 200,
        response,
      },
    ]);

    await expect(repositories.requests.find(deviceId, request)).resolves.toEqual({
      kind: 'conflict',
    });
  });

  it('rejects invalid stored responses', async () => {
    const { repositories } = fixture([
      {
        request_hash: fingerprintScan(request),
        http_status: 200,
        response: { outcome: 'UNKNOWN' },
      },
    ]);

    await expect(repositories.requests.find(deviceId, request)).rejects.toThrow(
      'SCAN_REQUEST_INVALID_STORED_RESPONSE',
    );
  });

  it('rejects a mismatched response timestamp', async () => {
    const { repositories } = fixture([
      {
        request_hash: fingerprintScan(request),
        http_status: 200,
        response: {
          ...response,
          scannedAt: '2026-12-13T05:00:00Z',
        },
      },
    ]);

    await expect(repositories.requests.find(deviceId, request)).rejects.toThrow(
      'SCAN_REQUEST_INVALID_STORED_EXCHANGE',
    );
  });

  it('persists the original scan and canonical response', async () => {
    const { query, repositories } = fixture([], 1);

    await repositories.requests.insert({
      deviceId,
      request,
      response,
      receivedAt: request.scannedAt,
      processedAt: request.scannedAt,
    });

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO public.kiosk_scan_requests'),
      [
        deviceId,
        request.scanId,
        fingerprintScan(request),
        request.scannedAt,
        request.scannedAt,
        request.scannedAt,
        JSON.stringify(response),
      ],
    );
  });

  it('rejects invalid processing chronology', async () => {
    const { query, repositories } = fixture();

    await expect(
      repositories.requests.insert({
        deviceId,
        request,
        response,
        receivedAt: '2026-12-13T05:00:00Z',
        processedAt: request.scannedAt,
      }),
    ).rejects.toThrow('SCAN_REQUEST_INVALID_PROCESSING_ORDER');

    expect(query).not.toHaveBeenCalled();
  });
});
