import { beforeEach, describe, expect, it, vi } from 'vitest';

import { KioskApiError } from '../src/kiosk/kioskApi';

const queueMocks = vi.hoisted(() => ({
  recoverInterruptedScans: vi.fn(),
  getPendingScans: vi.fn(),
  claimScan: vi.fn(),
  completeScan: vi.fn(),
  releaseScan: vi.fn(),
  rejectScan: vi.fn(),
  blockScanForAuthentication: vi.fn(),
  scheduleScanRetry: vi.fn(),
  hasAuthenticationBlockedScans: vi.fn(),
  hasOlderSyncingScans: vi.fn(),
}));

const lockMocks = vi.hoisted(() => ({
  request: vi.fn(),
}));

vi.mock('../src/kiosk/offline/scanQueue', () => ({
  recoverInterruptedScans: queueMocks.recoverInterruptedScans,
  getPendingScans: queueMocks.getPendingScans,
  claimScan: queueMocks.claimScan,
  completeScan: queueMocks.completeScan,
  releaseScan: queueMocks.releaseScan,
  rejectScan: queueMocks.rejectScan,
  blockScanForAuthentication: queueMocks.blockScanForAuthentication,
  scheduleScanRetry: queueMocks.scheduleScanRetry,
  hasAuthenticationBlockedScans: queueMocks.hasAuthenticationBlockedScans,
  hasOlderSyncingScans: queueMocks.hasOlderSyncingScans,
}));

import { calculateRetryDelayMs, syncPendingScans } from '../src/kiosk/offline/syncPendingScans';

const pendingScan = {
  id: 'scan-1',
  barcode: 'STUDENT001',
  scannedAt: '2026-12-10T10:00:00.000Z',
  status: 'PENDING' as const,
  attempts: 0,
};

const claimedScan = {
  ...pendingScan,
  status: 'SYNCING' as const,
  attempts: 1,
  syncStartedAt: '2026-12-10T10:01:00.000Z',
  claimToken: 'claim-token-1',
};

describe('syncPendingScans', () => {
  beforeEach(() => {
    vi.resetAllMocks();

    vi.stubGlobal('navigator', {
      locks: {
        request: lockMocks.request,
      },
    });

    lockMocks.request.mockImplementation((_name, _options, callback) =>
      Promise.resolve(
        callback({
          name: 'xie-library-kiosk-sync',
          mode: 'exclusive',
        }),
      ),
    );
    queueMocks.recoverInterruptedScans.mockResolvedValue(0);
    queueMocks.getPendingScans.mockResolvedValue([]);
    queueMocks.claimScan.mockResolvedValue(null);
    queueMocks.completeScan.mockResolvedValue(true);
    queueMocks.releaseScan.mockResolvedValue(true);
    queueMocks.rejectScan.mockResolvedValue(true);
    queueMocks.blockScanForAuthentication.mockResolvedValue(true);
    queueMocks.scheduleScanRetry.mockResolvedValue(true);
    queueMocks.hasAuthenticationBlockedScans.mockResolvedValue(false);
    queueMocks.hasOlderSyncingScans.mockResolvedValue(false);
  });

  it('does not submit newer scans while an older scan is still in flight', async () => {
    queueMocks.getPendingScans.mockResolvedValue([pendingScan]);
    queueMocks.hasOlderSyncingScans.mockResolvedValue(true);

    const submit = vi.fn().mockResolvedValue(undefined);

    const result = await syncPendingScans(submit);

    expect(submit).not.toHaveBeenCalled();
    expect(queueMocks.claimScan).not.toHaveBeenCalled();
    expect(result.processed).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('acquires the exclusive cross-tab lock before synchronizing', async () => {
    const result = await syncPendingScans(vi.fn());

    expect(lockMocks.request).toHaveBeenCalledWith(
      'xie-library-kiosk-sync',
      {
        mode: 'exclusive',
        ifAvailable: true,
      },
      expect.any(Function),
    );

    expect(queueMocks.recoverInterruptedScans).toHaveBeenCalledOnce();
    expect(result.skipped).toBe(0);
  });

  it('skips synchronization when another tab holds the lock', async () => {
    lockMocks.request.mockImplementationOnce((_name, _options, callback) =>
      Promise.resolve(callback(null)),
    );

    const submit = vi.fn();
    const result = await syncPendingScans(submit);

    expect(queueMocks.recoverInterruptedScans).not.toHaveBeenCalled();
    expect(queueMocks.getPendingScans).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();

    expect(result).toEqual({
      recovered: 0,
      processed: 0,
      failed: 0,
      skipped: 1,
      responses: [],
    });
  });

  it('skips synchronization when the Web Locks API is unavailable', async () => {
    vi.stubGlobal('navigator', {});

    const submit = vi.fn();
    const result = await syncPendingScans(submit);

    expect(lockMocks.request).not.toHaveBeenCalled();
    expect(queueMocks.recoverInterruptedScans).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(result.skipped).toBe(1);
  });

  it('skips synchronization when the cross-tab lock request fails', async () => {
    lockMocks.request.mockRejectedValueOnce(new Error('Lock request failed'));

    const submit = vi.fn();
    const result = await syncPendingScans(submit);

    expect(queueMocks.recoverInterruptedScans).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(result.skipped).toBe(1);
  });

  it('recovers interrupted scans before loading pending scans', async () => {
    queueMocks.recoverInterruptedScans.mockResolvedValue(2);

    const result = await syncPendingScans(vi.fn());

    expect(queueMocks.recoverInterruptedScans).toHaveBeenCalledOnce();
    expect(queueMocks.getPendingScans).toHaveBeenCalledOnce();
    expect(queueMocks.recoverInterruptedScans.mock.invocationCallOrder[0]).toBeLessThan(
      queueMocks.getPendingScans.mock.invocationCallOrder[0],
    );

    expect(result).toEqual({
      recovered: 2,
      processed: 0,
      failed: 0,
      skipped: 0,
      responses: [],
    });
  });

  it('submits a claimed scan and completes it after confirmation', async () => {
    queueMocks.getPendingScans.mockResolvedValue([pendingScan]);
    queueMocks.claimScan.mockResolvedValue(claimedScan);

    const mockResponse = {
      outcome: 'WELCOME',
    };

    const submit = vi.fn().mockResolvedValue(mockResponse);

    const result = await syncPendingScans(submit);

    expect(queueMocks.claimScan).toHaveBeenCalledWith('scan-1');
    expect(submit).toHaveBeenCalledWith(claimedScan);
    expect(queueMocks.completeScan).toHaveBeenCalledWith('scan-1', 'claim-token-1');
    expect(result.responses).toEqual([
      {
        scanId: 'scan-1',
        response: mockResponse,
      },
    ]);
    expect(queueMocks.releaseScan).not.toHaveBeenCalled();

    expect(result).toEqual({
      recovered: 0,
      processed: 1,
      failed: 0,
      skipped: 0,
      responses: [
        {
          scanId: 'scan-1',
          response: mockResponse,
        },
      ],
    });
  });

  it('stops at an older scan that cannot be claimed', async () => {
    const secondScan = {
      ...pendingScan,
      id: 'scan-2',
      barcode: 'STUDENT002',
    };

    queueMocks.getPendingScans.mockResolvedValue([pendingScan, secondScan]);

    const submit = vi.fn();

    const result = await syncPendingScans(submit);

    expect(queueMocks.claimScan).toHaveBeenCalledOnce();
    expect(queueMocks.claimScan).toHaveBeenCalledWith('scan-1');
    expect(submit).not.toHaveBeenCalled();
    expect(result.skipped).toBe(1);
  });

  it('stops at an older claimed scan without a claim token', async () => {
    const secondScan = {
      ...pendingScan,
      id: 'scan-2',
      barcode: 'STUDENT002',
    };

    queueMocks.getPendingScans.mockResolvedValue([pendingScan, secondScan]);
    queueMocks.claimScan.mockResolvedValue({
      ...claimedScan,
      claimToken: undefined,
    });

    const submit = vi.fn();

    const result = await syncPendingScans(submit);

    expect(queueMocks.claimScan).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    expect(queueMocks.completeScan).not.toHaveBeenCalled();
    expect(queueMocks.releaseScan).not.toHaveBeenCalled();
    expect(result.skipped).toBe(1);
  });

  it('pauses all synchronization when an authentication-blocked scan exists', async () => {
    const secondScan = {
      ...pendingScan,
      id: 'scan-2',
      barcode: 'STUDENT002',
    };

    queueMocks.getPendingScans.mockResolvedValue([pendingScan, secondScan]);
    queueMocks.hasAuthenticationBlockedScans.mockResolvedValue(true);

    const submit = vi.fn();

    const result = await syncPendingScans(submit);

    expect(queueMocks.hasAuthenticationBlockedScans).toHaveBeenCalledOnce();
    expect(queueMocks.claimScan).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(result.skipped).toBe(2);
  });

  it('does not claim or submit a scan before its retry time', async () => {
    const futureRetryAt = new Date(Date.now() + 60_000).toISOString();

    queueMocks.getPendingScans.mockResolvedValue([
      {
        ...pendingScan,
        nextAttemptAt: futureRetryAt,
      },
    ]);

    const submit = vi.fn();

    const result = await syncPendingScans(submit);

    expect(queueMocks.claimScan).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(result.processed).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('allows a scan to be submitted after its retry time', async () => {
    const pastRetryAt = new Date(Date.now() - 60_000).toISOString();

    queueMocks.getPendingScans.mockResolvedValue([
      {
        ...pendingScan,
        nextAttemptAt: pastRetryAt,
      },
    ]);
    queueMocks.claimScan.mockResolvedValue(claimedScan);

    const submit = vi.fn().mockResolvedValue({ outcome: 'WELCOME' });

    const result = await syncPendingScans(submit);

    expect(queueMocks.claimScan).toHaveBeenCalledWith('scan-1');
    expect(submit).toHaveBeenCalledWith(claimedScan);
    expect(queueMocks.completeScan).toHaveBeenCalledWith('scan-1', 'claim-token-1');
    expect(result.processed).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('schedules a retry after a temporary failure and stops processing the remaining queue', async () => {
    const secondScan = {
      ...pendingScan,
      id: 'scan-2',
      barcode: 'STUDENT002',
    };

    queueMocks.getPendingScans.mockResolvedValue([pendingScan, secondScan]);
    queueMocks.claimScan.mockResolvedValue(claimedScan);

    const submit = vi.fn().mockRejectedValue(new Error('Network unavailable'));

    const result = await syncPendingScans(submit);

    expect(submit).toHaveBeenCalledOnce();

    expect(queueMocks.scheduleScanRetry).toHaveBeenCalledOnce();

    const [scanId, claimToken, retryAt, reason] = queueMocks.scheduleScanRetry.mock.calls[0];

    expect(scanId).toBe('scan-1');
    expect(claimToken).toBe('claim-token-1');
    expect(Number.isFinite(Date.parse(retryAt))).toBe(true);
    expect(reason).toBe('Network unavailable');

    expect(queueMocks.releaseScan).not.toHaveBeenCalled();
    expect(queueMocks.completeScan).not.toHaveBeenCalled();
    expect(queueMocks.claimScan).toHaveBeenCalledOnce();

    expect(result).toEqual({
      recovered: 0,
      processed: 0,
      failed: 1,
      skipped: 0,
      responses: [],
    });
  });

  it('stops processing newer scans if completion fails', async () => {
    const secondScan = {
      ...pendingScan,
      id: 'scan-2',
      barcode: 'STUDENT002',
      scannedAt: '2026-12-10T10:01:00.000Z',
    };

    queueMocks.getPendingScans.mockResolvedValue([pendingScan, secondScan]);
    queueMocks.claimScan.mockResolvedValue(claimedScan);
    queueMocks.completeScan.mockResolvedValue(false);

    const submit = vi.fn().mockResolvedValue(undefined);

    const result = await syncPendingScans(submit);

    expect(submit).toHaveBeenCalledOnce();
    expect(queueMocks.claimScan).toHaveBeenCalledOnce();
    expect(queueMocks.completeScan).toHaveBeenCalledOnce();

    expect(result.processed).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.responses).toEqual([]);
  });

  it('coalesces concurrent synchronization calls', async () => {
    queueMocks.getPendingScans.mockResolvedValue([pendingScan]);
    queueMocks.claimScan.mockResolvedValue(claimedScan);

    let resolveSubmit: (() => void) | undefined;

    const firstSubmit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSubmit = resolve;
        }),
    );
    const secondSubmit = vi.fn().mockResolvedValue(undefined);

    const firstCall = syncPendingScans(firstSubmit);
    const secondCall = syncPendingScans(secondSubmit);

    expect(firstCall).toBe(secondCall);

    // Wait until the first submitter has actually started.
    await vi.waitFor(() => {
      expect(firstSubmit).toHaveBeenCalledOnce();
    });

    resolveSubmit?.();

    await Promise.all([firstCall, secondCall]);

    expect(secondSubmit).not.toHaveBeenCalled();
    expect(queueMocks.getPendingScans).toHaveBeenCalledOnce();
    expect(lockMocks.request).toHaveBeenCalledOnce();
  });

  it('blocks a scan and stops the queue after an authentication failure', async () => {
    const secondScan = {
      ...pendingScan,
      id: 'scan-2',
      barcode: 'STUDENT002',
    };

    queueMocks.getPendingScans.mockResolvedValue([pendingScan, secondScan]);
    queueMocks.claimScan.mockResolvedValue(claimedScan);

    const submit = vi.fn().mockRejectedValue(new KioskApiError('Authentication required', 401));

    const result = await syncPendingScans(submit);

    expect(submit).toHaveBeenCalledOnce();
    expect(queueMocks.blockScanForAuthentication).toHaveBeenCalledWith(
      'scan-1',
      'claim-token-1',
      'Authentication required',
    );
    expect(queueMocks.claimScan).toHaveBeenCalledOnce();
    expect(queueMocks.scheduleScanRetry).not.toHaveBeenCalled();

    expect(result.failed).toBe(1);
  });

  it('retains a permanent client rejection and continues processing', async () => {
    const secondScan = {
      ...pendingScan,
      id: 'scan-2',
      barcode: 'STUDENT002',
    };

    queueMocks.getPendingScans.mockResolvedValue([pendingScan, secondScan]);

    queueMocks.claimScan.mockResolvedValueOnce(claimedScan).mockResolvedValueOnce({
      ...claimedScan,
      id: 'scan-2',
      barcode: 'STUDENT002',
      claimToken: 'claim-token-2',
    });

    const submit = vi
      .fn()
      .mockRejectedValueOnce(new KioskApiError('Invalid scan', 400))
      .mockResolvedValueOnce(undefined);

    const result = await syncPendingScans(submit);

    expect(queueMocks.rejectScan).toHaveBeenCalledWith('scan-1', 'claim-token-1', 'Invalid scan');
    expect(submit).toHaveBeenCalledTimes(2);
    expect(queueMocks.completeScan).toHaveBeenCalledWith('scan-2', 'claim-token-2');

    expect(result.failed).toBe(1);
    expect(result.processed).toBe(1);
  });

  it('retries HTTP 425 and stops processing newer scans', async () => {
    const secondScan = {
      ...pendingScan,
      id: 'scan-2',
      barcode: 'STUDENT002',
    };

    queueMocks.getPendingScans.mockResolvedValue([pendingScan, secondScan]);
    queueMocks.claimScan.mockResolvedValue(claimedScan);

    const submit = vi.fn().mockRejectedValue(new KioskApiError('Too Early', 425));

    const result = await syncPendingScans(submit);

    expect(queueMocks.scheduleScanRetry).toHaveBeenCalledOnce();
    expect(queueMocks.scheduleScanRetry).toHaveBeenCalledWith(
      'scan-1',
      'claim-token-1',
      expect.any(String),
      'Too Early',
    );

    expect(queueMocks.rejectScan).not.toHaveBeenCalled();
    expect(queueMocks.completeScan).not.toHaveBeenCalled();
    expect(submit).toHaveBeenCalledOnce();
    expect(queueMocks.claimScan).toHaveBeenCalledOnce();

    expect(result.failed).toBe(1);
    expect(result.processed).toBe(0);
  });

  it('uses Retry-After when scheduling a rate-limited scan', async () => {
    queueMocks.getPendingScans.mockResolvedValue([pendingScan]);
    queueMocks.claimScan.mockResolvedValue(claimedScan);

    const submit = vi.fn().mockRejectedValue(new KioskApiError('Rate limited', 429, 30_000));

    await syncPendingScans(submit);

    expect(queueMocks.scheduleScanRetry).toHaveBeenCalledOnce();

    const [, , retryAt] = queueMocks.scheduleScanRetry.mock.calls[0];

    const delay = Date.parse(retryAt) - Date.now();

    expect(delay).toBeGreaterThanOrEqual(29_000);
    expect(delay).toBeLessThanOrEqual(31_000);
  });
});

describe('calculateRetryDelayMs', () => {
  it('doubles the retry delay after each failed attempt', () => {
    expect(calculateRetryDelayMs(1)).toBe(1000);
    expect(calculateRetryDelayMs(2)).toBe(2000);
    expect(calculateRetryDelayMs(3)).toBe(4000);
    expect(calculateRetryDelayMs(4)).toBe(8000);
  });

  it('caps exponential backoff at five minutes', () => {
    expect(calculateRetryDelayMs(10)).toBe(300_000);
    expect(calculateRetryDelayMs(20)).toBe(300_000);
  });

  it('uses Retry-After when it exceeds the calculated delay', () => {
    expect(calculateRetryDelayMs(1, 30_000)).toBe(30_000);
  });

  it('honors Retry-After even when it exceeds five minutes', () => {
    expect(calculateRetryDelayMs(1, 600_000)).toBe(600_000);
  });

  it('handles zero and negative attempt counts safely', () => {
    expect(calculateRetryDelayMs(0)).toBe(1000);
    expect(calculateRetryDelayMs(-2)).toBe(1000);
  });
});
