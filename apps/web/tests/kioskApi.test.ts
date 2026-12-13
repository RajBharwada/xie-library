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

function createResponse(
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    json: async () => data,
  } as Response;
}

describe('Kiosk frontend API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('returns zero for a past HTTP-date Retry-After value', async () => {
    const pastDate = new Date(Date.now() - 60_000).toUTCString();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(createResponse({}, 429, { 'Retry-After': pastDate })),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: 0,
    });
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

  it('aborts a request when the API timeout is reached', async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn((_url: string, options?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    const requestPromise = scanLibraryId(scanRequest);
    const rejectionAssertion = expect(requestPromise).rejects.toThrow(
      'Kiosk API request timed out.',
    );

    await vi.advanceTimersByTimeAsync(10_000);

    await rejectionAssertion;

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('parses a valid Retry-After delay in seconds', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(createResponse({}, 429, { 'Retry-After': '30' })),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: 30_000,
    });
  });

  it('ignores an excessively large Retry-After value', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          createResponse({}, 429, { 'Retry-After': '999999999999999999999999999' }),
        ),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: null,
    });
  });

  it('ignores a Retry-After value that overflows when converted to milliseconds', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(createResponse({}, 429, { 'Retry-After': '9007199254740991' })),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: null,
    });
  });

  it('ignores an invalid Retry-After value', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(createResponse({}, 429, { 'Retry-After': 'not-a-date' })),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: null,
    });
  });

  it('ignores an impossible HTTP-date Retry-After value', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        createResponse({}, 429, {
          'Retry-After': 'Mon, 32 Nov 2026 08:49:37 GMT',
        }),
      ),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: null,
    });
  });

  it('accepts a valid future HTTP-date Retry-After value', async () => {
    const futureDate = new Date(Date.now() + 60_000).toUTCString();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(createResponse({}, 429, { 'Retry-After': futureDate })),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: expect.any(Number),
    });
  });

  it('accepts a zero-second Retry-After value', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(createResponse({}, 429, { 'Retry-After': '0' })),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: 0,
    });
  });

  it('ignores a negative Retry-After delay-seconds value', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(createResponse({}, 429, { 'Retry-After': '-30' })),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: null,
    });
  });

  it('ignores a fractional Retry-After delay-seconds value', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(createResponse({}, 429, { 'Retry-After': '1.5' })),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: null,
    });
  });

  it('accepts whitespace around a valid Retry-After delay', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(createResponse({}, 429, { 'Retry-After': ' 30 ' })),
    );

    await expect(scanLibraryId(scanRequest)).rejects.toMatchObject({
      status: 429,
      retryAfterMs: 30_000,
    });
  });
});
