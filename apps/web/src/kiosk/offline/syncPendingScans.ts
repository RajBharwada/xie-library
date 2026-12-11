
import { KioskApiError } from '../kioskApi';

import {
  blockScanForAuthentication,
  claimScan,
  completeScan,
  getPendingScans,
  recoverInterruptedScans,
  rejectScan,
  scheduleScanRetry,
} from './scanQueue';

import type { QueuedScan } from './scanQueue';

export interface SyncResult {
  recovered: number;
  processed: number;
  failed: number;
  skipped: number;
}

export type ScanSubmitter = (scan: QueuedScan) => Promise<unknown>;

const BASE_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 5 * 60 * 1000;

let activeSync: Promise<SyncResult> | null = null;

export function calculateRetryDelayMs(
  attempts: number,
  retryAfterMs: number | null = null,
): number {
  const safeAttempts = Math.max(1, Math.floor(attempts));
  const exponentialDelay = Math.min(
    BASE_RETRY_DELAY_MS * 2 ** Math.min(safeAttempts - 1, 20),
    MAX_RETRY_DELAY_MS,
  );

  return Math.max(exponentialDelay, retryAfterMs ?? 0);
}

function isPermanentClientError(error: unknown): error is KioskApiError {
  return (
    error instanceof KioskApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  );
}

async function runSync(submit: ScanSubmitter): Promise<SyncResult> {
  const result: SyncResult = {
    recovered: 0,
    processed: 0,
    failed: 0,
    skipped: 0,
  };

  result.recovered = await recoverInterruptedScans();

  const pendingScans = await getPendingScans();
  const nowMs = Date.now();

  for (const pendingScan of pendingScans) {
    if (
      pendingScan.nextAttemptAt &&
      Date.parse(pendingScan.nextAttemptAt) > nowMs
    ) {
      result.skipped += 1;
      continue;
    }

    const claimedScan = await claimScan(pendingScan.id);

    if (!claimedScan || !claimedScan.claimToken) {
      result.skipped += 1;
      continue;
    }

    const claimToken = claimedScan.claimToken;

    try {
      // A resolved submitter promise means the server confirmed the scan.
      await submit(claimedScan);
    } catch (error) {
      result.failed += 1;

      if (error instanceof KioskApiError && error.isAuthenticationFailure) {
        await blockScanForAuthentication(
          claimedScan.id,
          claimToken,
          error.message,
        );

        // Do not submit further scans with invalid credentials.
        break;
      }

      if (isPermanentClientError(error)) {
        await rejectScan(
          claimedScan.id,
          claimToken,
          error.message,
        );

        // Preserve the rejected scan and continue with the remaining queue.
        continue;
      }

      const retryAfterMs =
        error instanceof KioskApiError ? error.retryAfterMs : null;

      const retryDelayMs = calculateRetryDelayMs(
        claimedScan.attempts,
        retryAfterMs,
      );

      await scheduleScanRetry(
        claimedScan.id,
        claimToken,
        new Date(Date.now() + retryDelayMs).toISOString(),
        error instanceof Error ? error.message : 'Temporary sync failure',
      );

      // Stop after a temporary failure to avoid repeatedly contacting an unavailable server.
      break;
    }

    const completed = await completeScan(
      claimedScan.id,
      claimToken,
    );

    if (completed) {
      result.processed += 1;
    } else {
      result.skipped += 1;
    }
  }

  return result;
}

export function syncPendingScans(
  submit: ScanSubmitter,
): Promise<SyncResult> {
  if (activeSync) {
    return activeSync;
  }

  const sync = runSync(submit).finally(() => {
    if (activeSync === sync) {
      activeSync = null;
    }
  });

  activeSync = sync;

  return sync;
}
