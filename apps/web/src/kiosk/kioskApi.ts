import { KioskScanResponseSchema } from '@xie-library/shared';

import type { KioskScanRequest, KioskScanResponse } from '@xie-library/shared';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

const API_REQUEST_TIMEOUT_MS = 10_000;

export class KioskApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryAfterMs: number | null = null,
  ) {
    super(message);
    this.name = 'KioskApiError';
  }

  get isAuthenticationFailure(): boolean {
    return this.status === 401 || this.status === 403;
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) {
    return null;
  }

  let delayMs: number;

  const trimmedValue = value.trim();

  // Retry-After delay-seconds must be a non-negative integer.
  if (/^\d+$/.test(trimmedValue)) {
    const seconds = Number(trimmedValue);

    if (!Number.isSafeInteger(seconds)) {
      return null;
    }

    delayMs = seconds * 1000;
  } else {
    // Retry-After must contain an HTTP date, not an arbitrary
    // string that JavaScript happens to interpret as a date.
    const isHttpDate =
      /^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \d{2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{2} \d{2}:\d{2}:\d{2} GMT|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [ \d]\d \d{2}:\d{2}:\d{2} \d{4})$/.test(
        trimmedValue,
      );

    if (!isHttpDate) {
      return null;
    }

    const dateMs = Date.parse(trimmedValue);

    if (!Number.isFinite(dateMs)) {
      return null;
    }

    delayMs = Math.max(0, dateMs - Date.now());
  }

  const maximumDateMs = 8.64e15;
  const remainingDateRange = maximumDateMs - Date.now();

  if (!Number.isFinite(delayMs) || !Number.isSafeInteger(delayMs) || delayMs > remainingDateRange) {
    return null;
  }

  return delayMs;
}

export async function scanLibraryId(scanRequest: KioskScanRequest): Promise<KioskScanResponse> {
  const controller = new AbortController();

  const timeoutId = setTimeout(() => {
    controller.abort();
  }, API_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${API_BASE_URL}/api/kiosk/scan`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(scanRequest),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new KioskApiError(
        `Kiosk API request failed (${response.status}).`,
        response.status,
        parseRetryAfter(response.headers?.get?.('Retry-After') ?? null),
      );
    }

    const responseData: unknown = await response.json();
    const parsedResponse = KioskScanResponseSchema.safeParse(responseData);

    if (!parsedResponse.success) {
      throw new Error('The server returned an invalid kiosk response.');
    }

    return parsedResponse.data;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error('Kiosk API request timed out.', { cause: error });
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}
