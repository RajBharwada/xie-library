import { KioskScanRequestSchema } from '@xie-library/shared';
import type { KioskScanRequest } from '@xie-library/shared';

export type QueuedScanStatus = 'PENDING' | 'SYNCING' | 'REJECTED' | 'AUTH_BLOCKED';

export interface QueuedScan {
  id: string;
  barcode: string;
  scannedAt: string;
  status: QueuedScanStatus;
  attempts: number;
  syncStartedAt?: string;
  claimToken?: string;
  nextAttemptAt?: string;
  lastError?: string;
}

const DATABASE_NAME = 'xie-library-kiosk';
const DATABASE_VERSION = 1;
const STORE_NAME = 'pending-scans';
const DEFAULT_STALE_AFTER_MS = 2 * 60 * 1000;

const MAX_STORED_ERROR_LENGTH = 80;

function sanitizeScanError(reason: string): string {
  const normalizedReason = reason.toLowerCase();

  let safeMessage = 'Scan synchronization failed.';

  if (normalizedReason.includes('auth')) {
    safeMessage = 'Authentication required.';
  } else if (
    normalizedReason.includes('invalid attendance') ||
    normalizedReason.includes('rejected') ||
    normalizedReason.includes('request failed')
  ) {
    safeMessage = 'Scan request rejected.';
  } else if (
    normalizedReason.includes('temporary') ||
    normalizedReason.includes('server') ||
    normalizedReason.includes('network') ||
    normalizedReason.includes('timeout')
  ) {
    safeMessage = 'Temporary synchronization failure.';
  }

  return safeMessage.slice(0, MAX_STORED_ERROR_LENGTH);
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available.'));
      return;
    }

    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;

      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, {
          keyPath: 'id',
        });

        store.createIndex('scannedAt', 'scannedAt');
        store.createIndex('status', 'status');
      }
    };

    request.onsuccess = () => {
      const database = request.result;

      database.onversionchange = () => database.close();

      resolve(database);
    };

    request.onerror = () =>
      reject(request.error ?? new Error('Unable to open scan queue database.'));
  });
}

export async function enqueueScanRequest(scanRequest: KioskScanRequest): Promise<QueuedScan> {
  const parsedRequest = KioskScanRequestSchema.safeParse(scanRequest);

  if (!parsedRequest.success) {
    throw new Error('Invalid kiosk scan request.');
  }

  const validatedRequest = parsedRequest.data;

  const scan: QueuedScan = {
    id: validatedRequest.scanId,
    barcode: validatedRequest.barcode,
    scannedAt: validatedRequest.scannedAt,
    status: 'PENDING',
    attempts: 0,
  };

  const database = await openDatabase();

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');

      transaction.objectStore(STORE_NAME).add(scan);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Unable to save queued scan.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Scan queue transaction aborted.'));
    });
  } finally {
    database.close();
  }
  return scan;
}

export async function enqueueScan(barcode: string): Promise<QueuedScan> {
  const normalizedBarcode = barcode.trim();

  if (!normalizedBarcode) {
    throw new Error('Barcode cannot be empty.');
  }

  return enqueueScanRequest({
    scanId: crypto.randomUUID(),
    barcode: normalizedBarcode,
    scannedAt: new Date().toISOString(),
  });
}

export async function getPendingScans(): Promise<QueuedScan[]> {
  const database = await openDatabase();

  try {
    return await new Promise<QueuedScan[]>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).getAll();

      let pendingScans: QueuedScan[] = [];

      request.onsuccess = () => {
        const scans = request.result as QueuedScan[];

        // Interim ordering: lexicographic comparison can differ from chronological
        // order when ISO timestamps have variable fractional-second precision.
        // Replace with the canonical shared comparator in a follow-up.
        pendingScans = scans
          .filter((scan) => scan.status === 'PENDING')
          .sort((a, b) => a.scannedAt.localeCompare(b.scannedAt));
      };

      request.onerror = () => reject(request.error ?? new Error('Unable to read pending scans.'));

      transaction.oncomplete = () => resolve(pendingScans);
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Unable to read pending scans.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Scan read transaction aborted.'));
    });
  } finally {
    database.close();
  }
}

export async function hasOlderSyncingScans(): Promise<boolean> {
  const database = await openDatabase();

  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).getAll();

      let hasOlderScan = false;

      request.onsuccess = () => {
        const scans = request.result as QueuedScan[];

        // Interim ordering: both this sort and the in-flight comparison below use
        // lexicographic timestamps, which are not precision-safe for variable
        // fractional-second precision. Replace with the canonical shared comparator.
        const pendingScans = scans
          .filter((scan) => scan.status === 'PENDING')
          .sort((a, b) => a.scannedAt.localeCompare(b.scannedAt));

        if (pendingScans.length === 0) {
          return;
        }

        const oldestPendingScan = pendingScans[0];

        if (!oldestPendingScan) {
          return;
        }

        hasOlderScan = scans.some(
          (scan) =>
            scan.status === 'SYNCING' &&
            scan.scannedAt.localeCompare(oldestPendingScan.scannedAt) < 0,
        );
      };

      request.onerror = () =>
        reject(request.error ?? new Error('Unable to inspect in-flight scans.'));

      transaction.oncomplete = () => resolve(hasOlderScan);
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Unable to inspect in-flight scans.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('In-flight scan inspection aborted.'));
    });
  } finally {
    database.close();
  }
}

export async function getPendingScanCount(): Promise<number> {
  return (await getPendingScans()).length;
}

export async function recoverInterruptedScans(
  nowMs: number = Date.now(),
  staleAfterMs: number = DEFAULT_STALE_AFTER_MS,
): Promise<number> {
  if (!Number.isFinite(nowMs)) {
    throw new Error('Recovery time must be valid.');
  }

  if (!Number.isFinite(staleAfterMs) || staleAfterMs < 0) {
    throw new Error('Recovery threshold must be a non-negative number.');
  }

  const database = await openDatabase();

  try {
    return await new Promise<number>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.getAll();

      let recoveredCount = 0;

      request.onsuccess = () => {
        const scans = request.result as QueuedScan[];

        for (const scan of scans) {
          if (scan.status !== 'SYNCING') {
            continue;
          }

          const startedAtMs = scan.syncStartedAt ? Date.parse(scan.syncStartedAt) : Number.NaN;

          const isStale = !Number.isFinite(startedAtMs) || nowMs - startedAtMs >= staleAfterMs;

          if (isStale) {
            const {
              claimToken: _claimToken,
              syncStartedAt: _syncStartedAt,
              ...scanWithoutClaim
            } = scan;

            store.put({
              ...scanWithoutClaim,
              status: 'PENDING',
            });

            recoveredCount += 1;
          }
        }
      };

      request.onerror = () =>
        reject(request.error ?? new Error('Unable to inspect interrupted scans.'));

      transaction.oncomplete = () => resolve(recoveredCount);
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Unable to recover interrupted scans.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Scan recovery transaction aborted.'));
    });
  } finally {
    database.close();
  }
}

export async function claimScan(
  id: string,
  nowMs: number = Date.now(),
): Promise<QueuedScan | null> {
  if (!Number.isFinite(nowMs)) {
    throw new Error('Claim time must be valid.');
  }

  const database = await openDatabase();

  try {
    return await new Promise<QueuedScan | null>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);

      let claimedScan: QueuedScan | null = null;

      request.onsuccess = () => {
        const scan = request.result as QueuedScan | undefined;

        if (!scan || scan.status !== 'PENDING') {
          return;
        }

        claimedScan = {
          ...scan,
          status: 'SYNCING',
          attempts: scan.attempts + 1,
          syncStartedAt: new Date(nowMs).toISOString(),
          claimToken: crypto.randomUUID(),
        };

        store.put(claimedScan);
      };

      request.onerror = () => reject(request.error ?? new Error('Unable to claim scan.'));

      transaction.oncomplete = () => resolve(claimedScan);
      transaction.onerror = () => reject(transaction.error ?? new Error('Unable to claim scan.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Scan claim transaction aborted.'));
    });
  } finally {
    database.close();
  }
}

export async function completeScan(id: string, claimToken: string): Promise<boolean> {
  const database = await openDatabase();

  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);

      let completed = false;

      request.onsuccess = () => {
        const scan = request.result as QueuedScan | undefined;

        if (!scan || scan.status !== 'SYNCING' || scan.claimToken !== claimToken) {
          return;
        }

        store.delete(id);
        completed = true;
      };

      request.onerror = () => reject(request.error ?? new Error('Unable to complete scan.'));

      transaction.oncomplete = () => resolve(completed);
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Unable to complete scan.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Scan completion transaction aborted.'));
    });
  } finally {
    database.close();
  }
}

export async function releaseScan(id: string, claimToken: string): Promise<boolean> {
  const database = await openDatabase();

  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);

      let released = false;

      request.onsuccess = () => {
        const scan = request.result as QueuedScan | undefined;

        if (!scan || scan.status !== 'SYNCING' || scan.claimToken !== claimToken) {
          return;
        }

        const {
          claimToken: _claimToken,
          syncStartedAt: _syncStartedAt,
          ...scanWithoutClaim
        } = scan;

        store.put({
          ...scanWithoutClaim,
          status: 'PENDING',
        });

        released = true;
      };

      request.onerror = () => reject(request.error ?? new Error('Unable to release scan.'));

      transaction.oncomplete = () => resolve(released);
      transaction.onerror = () => reject(transaction.error ?? new Error('Unable to release scan.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Scan release transaction aborted.'));
    });
  } finally {
    database.close();
  }
}

async function updateClaimedScan(
  id: string,
  claimToken: string,
  update: (scan: QueuedScan) => QueuedScan,
): Promise<boolean> {
  const database = await openDatabase();

  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);

      let updated = false;

      request.onsuccess = () => {
        const scan = request.result as QueuedScan | undefined;

        if (!scan || scan.status !== 'SYNCING' || scan.claimToken !== claimToken) {
          return;
        }

        const { claimToken: _claimToken, syncStartedAt: _syncStartedAt, ...cleanScan } = scan;

        store.put(update(cleanScan));
        updated = true;
      };

      request.onerror = () => reject(request.error ?? new Error('Unable to update queued scan.'));

      transaction.oncomplete = () => resolve(updated);
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Unable to update queued scan.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Scan update transaction aborted.'));
    });
  } finally {
    database.close();
  }
}

export async function rejectScan(id: string, claimToken: string, reason: string): Promise<boolean> {
  return updateClaimedScan(id, claimToken, (scan) => ({
    ...scan,
    status: 'REJECTED',
    lastError: sanitizeScanError(reason),
  }));
}

export async function blockScanForAuthentication(
  id: string,
  claimToken: string,
  reason: string,
): Promise<boolean> {
  return updateClaimedScan(id, claimToken, (scan) => ({
    ...scan,
    status: 'AUTH_BLOCKED',
    lastError: sanitizeScanError(reason),
  }));
}

export async function scheduleScanRetry(
  id: string,
  claimToken: string,
  nextAttemptAt: string,
  reason: string,
): Promise<boolean> {
  if (!Number.isFinite(Date.parse(nextAttemptAt))) {
    throw new Error('Retry time must be a valid date.');
  }

  return updateClaimedScan(id, claimToken, (scan) => ({
    ...scan,
    status: 'PENDING',
    nextAttemptAt,
    lastError: sanitizeScanError(reason),
  }));
}

export async function getRejectedScans(): Promise<QueuedScan[]> {
  const database = await openDatabase();

  try {
    return await new Promise<QueuedScan[]>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).getAll();

      let rejectedScans: QueuedScan[] = [];

      request.onsuccess = () => {
        // Interim display ordering; use the canonical shared comparator in the
        // follow-up so rejected scans also have precision-safe chronological order.
        rejectedScans = (request.result as QueuedScan[])
          .filter((scan) => scan.status === 'REJECTED')
          .sort((a, b) => a.scannedAt.localeCompare(b.scannedAt));
      };

      request.onerror = () => reject(request.error ?? new Error('Unable to read rejected scans.'));

      transaction.oncomplete = () => resolve(rejectedScans);
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Unable to read rejected scans.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Rejected scan read aborted.'));
    });
  } finally {
    database.close();
  }
}

export async function resumeAuthenticationBlockedScans(): Promise<number> {
  const database = await openDatabase();

  try {
    return await new Promise<number>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.getAll();

      let resumed = 0;

      request.onsuccess = () => {
        const scans = request.result as QueuedScan[];

        for (const scan of scans) {
          if (scan.status !== 'AUTH_BLOCKED') {
            continue;
          }

          store.put({
            ...scan,
            status: 'PENDING',
          });

          resumed += 1;
        }
      };

      request.onerror = () =>
        reject(request.error ?? new Error('Unable to inspect blocked scans.'));

      transaction.oncomplete = () => resolve(resumed);
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Unable to resume blocked scans.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Blocked scan update aborted.'));
    });
  } finally {
    database.close();
  }
}

export async function hasAuthenticationBlockedScans(): Promise<boolean> {
  const database = await openDatabase();

  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).getAll();

      let hasBlockedScans = false;

      request.onsuccess = () => {
        const scans = request.result as QueuedScan[];
        hasBlockedScans = scans.some((scan) => scan.status === 'AUTH_BLOCKED');
      };

      request.onerror = () =>
        reject(request.error ?? new Error('Unable to inspect authentication-blocked scans.'));

      transaction.oncomplete = () => resolve(hasBlockedScans);
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Unable to inspect authentication-blocked scans.'));
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Authentication-blocked scan inspection aborted.'));
    });
  } finally {
    database.close();
  }
}
