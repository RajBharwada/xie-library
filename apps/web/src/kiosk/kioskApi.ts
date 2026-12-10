import {
  KioskScanResponseSchema,
} from '@xie-library/shared';

import type {
  KioskScanResponse,
} from '@xie-library/shared';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

export async function scanLibraryId(
  barcode: string,
): Promise<KioskScanResponse> {
  const response = await fetch(`${API_BASE_URL}/api/kiosk/scan`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ barcode }),
  });

  if (!response.ok) {
    throw new Error(`Kiosk API request failed (${response.status}).`);
  }

  const responseData: unknown = await response.json();

  const parsedResponse = KioskScanResponseSchema.safeParse(responseData);

  if (!parsedResponse.success) {
    throw new Error('The server returned an invalid kiosk response.');
  }

  return parsedResponse.data;
}
