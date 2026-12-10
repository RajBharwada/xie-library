// @vitest-environment jsdom

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it } from 'vitest';

import {
  enqueueScan,
  getPendingScanCount,
  getPendingScans,
  recoverInterruptedScans,
  claimScan,
  completeScan,
  releaseScan,
} from '../src/kiosk/offline/scanQueue.js';

async function seedSyncingScan(syncStartedAt?: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('xie-library-kiosk', 1);

    request.onupgradeneeded = () => {
      const database = request.result;

      if (!database.objectStoreNames.contains('pending-scans')) {
        const store = database.createObjectStore('pending-scans', {
          keyPath: 'id',
        });

        store.createIndex('scannedAt', 'scannedAt');
        store.createIndex('status', 'status');
      }
    };

    request.onerror = () => reject(request.error);

    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('pending-scans', 'readwrite');

      transaction.objectStore('pending-scans').add({
        id: crypto.randomUUID(),
        barcode: 'STUDENT-SYNC',
        scannedAt: new Date().toISOString(),
        status: 'SYNCING',
        attempts: 1,
        ...(syncStartedAt ? { syncStartedAt } : {}),
        claimToken: 'old-claim-token',
      });

      transaction.oncomplete = () => {
        database.close();
        resolve();
      };

      transaction.onerror = () => {
        database.close();
        reject(transaction.error);
      };

      transaction.onabort = () => {
        database.close();
        reject(transaction.error);
      };
    };
  });
}

describe('Kiosk offline scan queue', () => {
  beforeEach(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('xie-library-kiosk');

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(
        new Error('Database deletion was blocked by an open connection.'),
      );
    });
  });

  it('stores a scan as pending', async () => {
    const scan = await enqueueScan('STUDENT-001');

    expect(scan.barcode).toBe('STUDENT-001');
    expect(scan.status).toBe('PENDING');
    expect(scan.attempts).toBe(0);
    expect(scan.id).toBeTruthy();
    expect(scan.scannedAt).toBeTruthy();
  });

  it('trims whitespace from a barcode', async () => {
    const scan = await enqueueScan('  STUDENT-002  ');

    expect(scan.barcode).toBe('STUDENT-002');
  });

  it('rejects an empty barcode', async () => {
    await expect(enqueueScan('   ')).rejects.toThrow(
      'Barcode cannot be empty.',
    );
  });

  it('returns pending scans', async () => {
    await enqueueScan('STUDENT-003');

    const scans = await getPendingScans();

    expect(scans).toHaveLength(1);
    expect(scans[0].barcode).toBe('STUDENT-003');
  });

  it('returns the pending scan count', async () => {
    await enqueueScan('STUDENT-004');
    await enqueueScan('STUDENT-005');

    expect(await getPendingScanCount()).toBe(2);
  });

  it('assigns a unique ID to each scan', async () => {
    const first = await enqueueScan('STUDENT-006');
    const second = await enqueueScan('STUDENT-007');

    expect(first.id).not.toBe(second.id);
  });

  it('preserves scans after reopening the database', async () => {
    await enqueueScan('STUDENT-008');

    const scans = await getPendingScans();

    expect(scans.map((scan) => scan.barcode)).toContain('STUDENT-008');
  });

  it('recovers a scan that has been syncing for over two minutes', async () => {
    const nowMs = Date.now();

    await seedSyncingScan(
      new Date(nowMs - 3 * 60 * 1000).toISOString(),
    );

    expect(await recoverInterruptedScans(nowMs)).toBe(1);
    expect(await getPendingScanCount()).toBe(1);
  });

  it('does not recover a recently syncing scan', async () => {
    const nowMs = Date.now();

    await seedSyncingScan(
      new Date(nowMs - 30 * 1000).toISOString(),
    );

    expect(await recoverInterruptedScans(nowMs)).toBe(0);
    expect(await recoverInterruptedScans(nowMs + 30 * 1000)).toBe(0);
  });

  it('recovers a syncing scan with no timestamp', async () => {
    await seedSyncingScan();

    expect(await recoverInterruptedScans()).toBe(1);
    expect(await getPendingScanCount()).toBe(1);
  });

  it('claims a pending scan and records its attempt and token', async () => {
    const scan = await enqueueScan('STUDENT-CLAIM');
    const claimed = await claimScan(scan.id, 1000000);

    expect(claimed?.status).toBe('SYNCING');
    expect(claimed?.attempts).toBe(1);
    expect(claimed?.syncStartedAt).toBe(new Date(1000000).toISOString());
    expect(claimed?.claimToken).toBeTruthy();
  });

  it('does not allow the same scan to be claimed twice', async () => {
    const scan = await enqueueScan('STUDENT-DOUBLE-CLAIM');

    expect(await claimScan(scan.id)).not.toBeNull();
    expect(await claimScan(scan.id)).toBeNull();
  });

  it('completes and removes a syncing scan with its claim token', async () => {
    const scan = await enqueueScan('STUDENT-COMPLETE');
    const claimed = await claimScan(scan.id);

    expect(claimed?.claimToken).toBeTruthy();

    expect(
      await completeScan(scan.id, claimed!.claimToken!),
    ).toBe(true);

    expect(await getPendingScanCount()).toBe(0);
  });

  it('does not complete a scan with an incorrect claim token', async () => {
    const scan = await enqueueScan('STUDENT-WRONG-TOKEN');
    await claimScan(scan.id);

    expect(await completeScan(scan.id, 'incorrect-token')).toBe(false);
    expect(await getPendingScanCount()).toBe(0);
  });

  it('releases a failed scan back to pending with its claim token', async () => {
    const scan = await enqueueScan('STUDENT-RELEASE');
    const claimed = await claimScan(scan.id);

    expect(
      await releaseScan(scan.id, claimed!.claimToken!),
    ).toBe(true);

    const pending = await getPendingScans();

    expect(pending).toHaveLength(1);
    expect(pending[0].status).toBe('PENDING');
    expect(pending[0].attempts).toBe(1);
    expect(pending[0].syncStartedAt).toBeUndefined();
    expect(pending[0].claimToken).toBeUndefined();
  });

  it('does not release a scan with an incorrect claim token', async () => {
    const scan = await enqueueScan('STUDENT-WRONG-RELEASE');
    await claimScan(scan.id);

    expect(await releaseScan(scan.id, 'incorrect-token')).toBe(false);
    expect(await getPendingScanCount()).toBe(0);
  });

  it('does not allow an old claim to complete a recovered and reclaimed scan', async () => {
    const scan = await enqueueScan('STUDENT-OLD-CLAIM');
    const oldClaim = await claimScan(scan.id, 1000000);

    expect(oldClaim?.claimToken).toBeTruthy();

    await recoverInterruptedScans(
      1000000 + 3 * 60 * 1000,
    );

    const newClaim = await claimScan(
      scan.id,
      1000000 + 3 * 60 * 1000,
    );

    expect(newClaim?.claimToken).toBeTruthy();
    expect(newClaim?.claimToken).not.toBe(oldClaim?.claimToken);

    expect(
      await completeScan(scan.id, oldClaim!.claimToken!),
    ).toBe(false);

    expect(
      await completeScan(scan.id, newClaim!.claimToken!),
    ).toBe(true);
  });

  it('does not allow an old claim to release a newer claim', async () => {
    const scan = await enqueueScan('STUDENT-OLD-RELEASE');
    const oldClaim = await claimScan(scan.id, 1000000);

    await recoverInterruptedScans(
      1000000 + 3 * 60 * 1000,
    );

    const newClaim = await claimScan(
      scan.id,
      1000000 + 3 * 60 * 1000,
    );

    expect(
      await releaseScan(scan.id, oldClaim!.claimToken!),
    ).toBe(false);

    expect(
      await completeScan(scan.id, newClaim!.claimToken!),
    ).toBe(true);
  });
});
