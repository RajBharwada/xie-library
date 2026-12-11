import { afterEach, describe, expect, it, vi } from 'vitest';

import { scanLibraryId } from '../src/kiosk/kioskApi.js';

const scannedAt = '2026-12-10T10:00:00.000Z';

const scanRequest = {
  scanId: '550e8400-e29b-41d4-a716-446655440000',
  barcode: 'STUDENT-001',
  scannedAt,
};

const person = {
  firstName: 'Aarav',
  department: 'Computer Engineering',
};

function createResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response;
}

describe('Kiosk frontend API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the barcode to the kiosk scan endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      createResponse({
        outcome: 'WELCOME',
        attendanceAction: 'ENTRY',
        person,
        scannedAt,
      }),
    );

    vi.stubGlobal('fetch', fetchMock);

    await scanLibraryId(scanRequest);

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/kiosk/scan',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(scanRequest),
      }),
    );
  });

  it('accepts a successful WELCOME response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        createResponse({
          outcome: 'WELCOME',
          attendanceAction: 'ENTRY',
          person,
          scannedAt,
        }),
      ),
    );

    const result = await scanLibraryId(scanRequest);

    expect(result).toMatchObject({
  outcome: 'WELCOME',
  attendanceAction: 'ENTRY',
  person: {
    firstName: 'Aarav',
  },
});
  });

  it('accepts a successful GOODBYE response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        createResponse({
          outcome: 'GOODBYE',
          attendanceAction: 'EXIT',
          person,
          scannedAt,
        }),
      ),
    );

    const result = await scanLibraryId(scanRequest);

    expect(result).toMatchObject({
  outcome: 'GOODBYE',
  attendanceAction: 'EXIT',
});
  });

  it('accepts an INVALID_ID response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        createResponse({
          outcome: 'INVALID_ID',
          scannedAt,
        }),
      ),
    );

    const result = await scanLibraryId({ ...scanRequest, barcode: 'UNKNOWN-001' });

    expect(result.outcome).toBe('INVALID_ID');
  });

  it('accepts an INACTIVE_ID response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        createResponse({
          outcome: 'INACTIVE_ID',
          person,
          scannedAt,
        }),
      ),
    );

    const result = await scanLibraryId(scanRequest);

    expect(result.outcome).toBe('INACTIVE_ID');
  });

  it('accepts an ALREADY_LOGGED response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        createResponse({
          outcome: 'ALREADY_LOGGED',
          person,
          scannedAt,
        }),
      ),
    );

    const result = await scanLibraryId(scanRequest);

    expect(result.outcome).toBe('ALREADY_LOGGED');
  });

  it('throws an error when the server returns HTTP 500', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(createResponse({ message: 'Internal Server Error' }, 500)),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toThrow('Kiosk API request failed (500).');
  });

  it('rejects an invalid server response structure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        createResponse({
          outcome: 'WELCOME',
          attendanceAction: 'EXIT',
          person,
          scannedAt,
        }),
      ),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toThrow(
      'The server returned an invalid kiosk response.',
    );
  });

  it('propagates network errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network unavailable')));

    await expect(scanLibraryId(scanRequest)).rejects.toThrow('Network unavailable');
  });
});
