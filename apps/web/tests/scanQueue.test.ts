// @vitest-environment jsdom

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it } from 'vitest';

import {
  enqueueScan,
  enqueueScanRequest,
  getPendingScanCount,
  getPendingScans,
  hasOlderSyncingScans,
  recoverInterruptedScans,
  claimScan,
  completeScan,
  releaseScan,
  rejectScan,
  blockScanForAuthentication,
  scheduleScanRetry,
  getRejectedScans,
  resumeAuthenticationBlockedScans,
} from '../src/kiosk/offline/scanQueue.js';

async function seedSyncingScan(
  syncStartedAt?: string,
  scannedAt: string = new Date().toISOString(),
): Promise<void> {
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
        scannedAt,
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
      request.onblocked = () =>
        reject(new Error('Database deletion was blocked by an open connection.'));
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
    await expect(enqueueScan('   ')).rejects.toThrow('Barcode cannot be empty.');
  });

  it('preserves the original scan ID and timestamp when queuing a scan request', async () => {
    const scanRequest = {
      scanId: '550e8400-e29b-41d4-a716-446655440000',
      barcode: 'STUDENT-003',
      scannedAt: '2026-12-10T10:00:00.000Z',
    };

    const scan = await enqueueScanRequest(scanRequest);

    expect(scan.id).toBe(scanRequest.scanId);
    expect(scan.barcode).toBe(scanRequest.barcode);
    expect(scan.scannedAt).toBe(scanRequest.scannedAt);
    expect(scan.status).toBe('PENDING');
    expect(scan.attempts).toBe(0);
  });

  it.each([
    {
      scanId: 'not-a-uuid',
      barcode: 'STUDENT-INVALID',
      scannedAt: '2026-12-10T10:00:00.000Z',
    },
    {
      scanId: '550e8400-e29b-41d4-a716-446655440000',
      barcode: 'STUDENT-INVALID',
      scannedAt: 'not-a-date',
    },
    {
      scanId: '550e8400-e29b-41d4-a716-446655440000',
      barcode: 'STUDENT-INVALID',
      scannedAt: '2026-12-10T10:00:00.000Z',
      unexpectedField: true,
    },
  ])('rejects an invalid complete scan request', async (request) => {
    await expect(enqueueScanRequest(request as never)).rejects.toThrow(
      'Invalid kiosk scan request.',
    );

    expect(await getPendingScanCount()).toBe(0);
  });

  it('rejects a duplicate scan request ID instead of overwriting the existing scan', async () => {
    const scanRequest = {
      scanId: '550e8400-e29b-41d4-a716-446655440001',
      barcode: 'STUDENT-004',
      scannedAt: '2026-12-10T11:00:00.000Z',
    };

    await enqueueScanRequest(scanRequest);

    await expect(enqueueScanRequest(scanRequest)).rejects.toBeDefined();

    const pendingScans = await getPendingScans();

    expect(pendingScans).toHaveLength(1);
    expect(pendingScans[0].id).toBe(scanRequest.scanId);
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

    await seedSyncingScan(new Date(nowMs - 3 * 60 * 1000).toISOString());

    expect(await recoverInterruptedScans(nowMs)).toBe(1);
    expect(await getPendingScanCount()).toBe(1);
  });

  it('preserves scan identity and timestamp when recovering an interrupted scan', async () => {
    const scan = await enqueueScan('STUDENT-RECOVERY-IDENTITY');
    const claimed = await claimScan(scan.id, 1000000);

    expect(claimed).not.toBeNull();

    expect(await recoverInterruptedScans(1000000 + 3 * 60 * 1000)).toBe(1);

    const pending = await getPendingScans();

    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(scan.id);
    expect(pending[0].barcode).toBe(scan.barcode);
    expect(pending[0].scannedAt).toBe(scan.scannedAt);
    expect(pending[0].status).toBe('PENDING');
    expect(pending[0].attempts).toBe(1);
    expect(pending[0].claimToken).toBeUndefined();
    expect(pending[0].syncStartedAt).toBeUndefined();
  });

  it('does not recover a recently syncing scan', async () => {
    const nowMs = Date.now();

    await seedSyncingScan(new Date(nowMs - 30 * 1000).toISOString());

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

    expect(await completeScan(scan.id, claimed!.claimToken!)).toBe(true);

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

    expect(await releaseScan(scan.id, claimed!.claimToken!)).toBe(true);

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

    await recoverInterruptedScans(1000000 + 3 * 60 * 1000);

    const newClaim = await claimScan(scan.id, 1000000 + 3 * 60 * 1000);

    expect(newClaim?.claimToken).toBeTruthy();
    expect(newClaim?.claimToken).not.toBe(oldClaim?.claimToken);

    expect(await completeScan(scan.id, oldClaim!.claimToken!)).toBe(false);

    expect(await completeScan(scan.id, newClaim!.claimToken!)).toBe(true);
  });

  it('does not allow an old claim to release a newer claim', async () => {
    const scan = await enqueueScan('STUDENT-OLD-RELEASE');
    const oldClaim = await claimScan(scan.id, 1000000);

    await recoverInterruptedScans(1000000 + 3 * 60 * 1000);

    const newClaim = await claimScan(scan.id, 1000000 + 3 * 60 * 1000);

    expect(await releaseScan(scan.id, oldClaim!.claimToken!)).toBe(false);

    expect(await completeScan(scan.id, newClaim!.claimToken!)).toBe(true);
  });

  it('retains a rejected scan for operator review', async () => {
    const scan = await enqueueScan('STUDENT-REJECTED');
    const claimed = await claimScan(scan.id);

    const sensitiveMessage = 'Invalid attendance state: password=secret-token-987654321';

    expect(await rejectScan(scan.id, claimed!.claimToken!, sensitiveMessage)).toBe(true);

    const rejected = await getRejectedScans();

    expect(rejected).toHaveLength(1);
    expect(rejected[0].id).toBe(scan.id);
    expect(rejected[0].status).toBe('REJECTED');
    expect(rejected[0].lastError).toBe('Scan request rejected.');
    expect(rejected[0].lastError).not.toContain('secret-token');
    expect(rejected[0].lastError!.length).toBeLessThanOrEqual(80);
    expect(await getPendingScanCount()).toBe(0);
  });

  it('does not persist arbitrary or sensitive error messages', async () => {
    const scan = await enqueueScan('STUDENT-SANITIZED-ERROR');
    const claimed = await claimScan(scan.id);

    const sensitiveMessage = 'Temporary server failure: password=secret-token-123456789';

    expect(
      await scheduleScanRetry(
        scan.id,
        claimed!.claimToken!,
        '2026-12-11T13:00:00.000Z',
        sensitiveMessage,
      ),
    ).toBe(true);

    const pending = await getPendingScans();

    expect(pending[0].lastError).toBe('Temporary synchronization failure.');
    expect(pending[0].lastError).not.toContain('secret-token');
    expect(pending[0].lastError!.length).toBeLessThanOrEqual(80);
  });

  it('blocks a scan after an authentication failure', async () => {
    const scan = await enqueueScan('STUDENT-AUTH-BLOCKED');
    const claimed = await claimScan(scan.id);

    const sensitiveMessage = 'Authentication expired: token=secret-token-123456789';

    expect(await blockScanForAuthentication(scan.id, claimed!.claimToken!, sensitiveMessage)).toBe(
      true,
    );

    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('xie-library-kiosk', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    const storedScan = await new Promise<{
      status: string;
      lastError?: string;
    }>((resolve, reject) => {
      const transaction = database.transaction('pending-scans', 'readonly');
      const request = transaction.objectStore('pending-scans').get(scan.id);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    database.close();

    expect(storedScan.status).toBe('AUTH_BLOCKED');
    expect(storedScan.lastError).toBe('Authentication required.');
    expect(storedScan.lastError).not.toContain('secret-token');
    expect(storedScan.lastError!.length).toBeLessThanOrEqual(80);

    expect(await getRejectedScans()).toHaveLength(0);
    expect(await getPendingScanCount()).toBe(0);
  });

  it('resumes authentication-blocked scans after authentication is restored', async () => {
    const scan = await enqueueScan('STUDENT-AUTH-RESUME');
    const claimed = await claimScan(scan.id);

    await blockScanForAuthentication(scan.id, claimed!.claimToken!, 'Authentication expired');

    expect(await resumeAuthenticationBlockedScans()).toBe(1);
    expect(await getPendingScanCount()).toBe(1);
  });

  it('schedules a retry without changing the original scan identity', async () => {
    const scan = await enqueueScan('STUDENT-RETRY');
    const claimed = await claimScan(scan.id);
    const retryAt = '2026-12-11T12:30:00.000Z';

    expect(
      await scheduleScanRetry(scan.id, claimed!.claimToken!, retryAt, 'Temporary server failure'),
    ).toBe(true);

    const pending = await getPendingScans();

    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe(scan.id);
    expect(pending[0].barcode).toBe(scan.barcode);
    expect(pending[0].scannedAt).toBe(scan.scannedAt);
    expect(pending[0].nextAttemptAt).toBe(retryAt);
    expect(pending[0].lastError).toBe('Temporary synchronization failure.');
    expect(pending[0].attempts).toBe(1);
  });

  it('rejects an invalid retry date', async () => {
    const scan = await enqueueScan('STUDENT-INVALID-RETRY');
    const claimed = await claimScan(scan.id);

    await expect(
      scheduleScanRetry(scan.id, claimed!.claimToken!, 'not-a-date', 'Temporary failure'),
    ).rejects.toThrow('Retry time must be a valid date.');
  });

  it('detects an older in-flight scan before a newer pending scan', async () => {
    const nowMs = Date.now();

    await seedSyncingScan(new Date(nowMs - 30_000).toISOString(), '2026-12-12T09:00:00.000Z');

    await enqueueScanRequest({
      scanId: '550e8400-e29b-41d4-a716-446655440010',
      barcode: 'STUDENT-NEWER',
      scannedAt: '2026-12-12T09:01:00.000Z',
    });

    expect(await hasOlderSyncingScans()).toBe(true);
  });

  it('does not block a pending scan when the in-flight scan is newer', async () => {
    await seedSyncingScan(new Date().toISOString(), '2026-12-12T09:02:00.000Z');

    await enqueueScanRequest({
      scanId: '550e8400-e29b-41d4-a716-446655440011',
      barcode: 'STUDENT-OLDER',
      scannedAt: '2026-12-12T09:01:00.000Z',
    });

    expect(await hasOlderSyncingScans()).toBe(false);
  });
});
