export type QueuedScanStatus = 'PENDING' | 'SYNCING';

export interface QueuedScan {
  id: string;
  barcode: string;
  scannedAt: string;
  status: QueuedScanStatus;
  attempts: number;
  syncStartedAt?: string;
  claimToken?: string;
}

const DATABASE_NAME = 'xie-library-kiosk';
const DATABASE_VERSION = 1;
const STORE_NAME = 'pending-scans';
const DEFAULT_STALE_AFTER_MS = 2 * 60 * 1000;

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

    request.onerror = () => reject(
      request.error ?? new Error('Unable to open scan queue database.'),
    );
  });
}

export async function enqueueScan(
  barcode: string,
): Promise<QueuedScan> {
  const normalizedBarcode = barcode.trim();

  if (!normalizedBarcode) {
    throw new Error('Barcode cannot be empty.');
  }

  const scan: QueuedScan = {
    id: crypto.randomUUID(),
    barcode: normalizedBarcode,
    scannedAt: new Date().toISOString(),
    status: 'PENDING',
    attempts: 0,
  };

  const database = await openDatabase();

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');

      transaction.objectStore(STORE_NAME).add(scan);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(
        transaction.error ?? new Error('Unable to save queued scan.'),
      );
      transaction.onabort = () => reject(
        transaction.error ?? new Error('Scan queue transaction aborted.'),
      );
    });
  } finally {
    database.close();
  }

  return scan;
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

        pendingScans = scans
          .filter((scan) => scan.status === 'PENDING')
          .sort((a, b) => a.scannedAt.localeCompare(b.scannedAt));
      };

      request.onerror = () => reject(
        request.error ?? new Error('Unable to read pending scans.'),
      );

      transaction.oncomplete = () => resolve(pendingScans);
      transaction.onerror = () => reject(
        transaction.error ?? new Error('Unable to read pending scans.'),
      );
      transaction.onabort = () => reject(
        transaction.error ?? new Error('Scan read transaction aborted.'),
      );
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

          const startedAtMs = scan.syncStartedAt
            ? Date.parse(scan.syncStartedAt)
            : Number.NaN;

          const isStale =
            !Number.isFinite(startedAtMs) ||
            nowMs - startedAtMs >= staleAfterMs;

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

      request.onerror = () => reject(
        request.error ?? new Error('Unable to inspect interrupted scans.'),
      );

      transaction.oncomplete = () => resolve(recoveredCount);
      transaction.onerror = () => reject(
        transaction.error ?? new Error('Unable to recover interrupted scans.'),
      );
      transaction.onabort = () => reject(
        transaction.error ?? new Error('Scan recovery transaction aborted.'),
      );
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

      request.onerror = () => reject(
        request.error ?? new Error('Unable to claim scan.'),
      );

      transaction.oncomplete = () => resolve(claimedScan);
      transaction.onerror = () => reject(
        transaction.error ?? new Error('Unable to claim scan.'),
      );
      transaction.onabort = () => reject(
        transaction.error ?? new Error('Scan claim transaction aborted.'),
      );
    });
  } finally {
    database.close();
  }
}

export async function completeScan(
  id: string,
  claimToken: string,
): Promise<boolean> {
  const database = await openDatabase();

  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);

      let completed = false;

      request.onsuccess = () => {
        const scan = request.result as QueuedScan | undefined;

        if (
          !scan ||
          scan.status !== 'SYNCING' ||
          scan.claimToken !== claimToken
        ) {
          return;
        }

        store.delete(id);
        completed = true;
      };

      request.onerror = () => reject(
        request.error ?? new Error('Unable to complete scan.'),
      );

      transaction.oncomplete = () => resolve(completed);
      transaction.onerror = () => reject(
        transaction.error ?? new Error('Unable to complete scan.'),
      );
      transaction.onabort = () => reject(
        transaction.error ?? new Error('Scan completion transaction aborted.'),
      );
    });
  } finally {
    database.close();
  }
}

export async function releaseScan(
  id: string,
  claimToken: string,
): Promise<boolean> {
  const database = await openDatabase();

  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(id);

      let released = false;

      request.onsuccess = () => {
        const scan = request.result as QueuedScan | undefined;

        if (
          !scan ||
          scan.status !== 'SYNCING' ||
          scan.claimToken !== claimToken
        ) {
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

      request.onerror = () => reject(
        request.error ?? new Error('Unable to release scan.'),
      );

      transaction.oncomplete = () => resolve(released);
      transaction.onerror = () => reject(
        transaction.error ?? new Error('Unable to release scan.'),
      );
      transaction.onabort = () => reject(
        transaction.error ?? new Error('Scan release transaction aborted.'),
      );
    });
  } finally {
    database.close();
  }
}
