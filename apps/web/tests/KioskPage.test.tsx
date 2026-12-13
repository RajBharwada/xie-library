// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

import type { KioskScanResponse } from '@xie-library/shared';

const { mockScanLibraryId, mockEnqueueScanRequest, mockGetPendingScanCount, mockSyncPendingScans } =
  vi.hoisted(() => ({
    mockScanLibraryId: vi.fn(),
    mockEnqueueScanRequest: vi.fn(),
    mockGetPendingScanCount: vi.fn(),
    mockSyncPendingScans: vi.fn(),
  }));

vi.mock('../src/kiosk/kioskApi', () => ({
  scanLibraryId: mockScanLibraryId,
}));

vi.mock('../src/kiosk/offline/scanQueue', () => ({
  enqueueScanRequest: mockEnqueueScanRequest,
  getPendingScanCount: mockGetPendingScanCount,
}));

vi.mock('../src/kiosk/offline/syncPendingScans', () => ({
  syncPendingScans: mockSyncPendingScans,
}));

import { KioskPage } from '../src/kiosk/KioskPage';

const scannedAt = '2026-12-10T10:00:00.000Z';

const person = {
  firstName: 'Aarav',
  department: 'Computer Engineering',
};

beforeEach(() => {
  mockGetPendingScanCount.mockResolvedValue(0);

  mockEnqueueScanRequest.mockImplementation(async (request) => ({
    id: request.scanId,
    barcode: request.barcode,
    scannedAt: request.scannedAt,
    status: 'PENDING',
    attempts: 0,
  }));

  mockSyncPendingScans.mockImplementation(async (submit) => {
    const calls = mockEnqueueScanRequest.mock.calls;
    const request = calls[calls.length - 1][0];

    const queuedScan = {
      id: request.scanId,
      barcode: request.barcode,
      scannedAt: request.scannedAt,
      status: 'PENDING',
      attempts: 0,
    };

    try {
      const response = await submit(queuedScan);

      return {
        recovered: 0,
        processed: 1,
        failed: 0,
        skipped: 0,
        responses: [{ scanId: request.scanId, response }],
      };
    } catch {
      return {
        recovered: 0,
        processed: 0,
        failed: 1,
        skipped: 0,
        responses: [],
      };
    }
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();

  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: true,
  });
});

async function submitBarcode(barcode = 'STUDENT-001') {
  const input = screen.getByLabelText('Library ID Barcode');

  fireEvent.change(input, {
    target: { value: barcode },
  });

  fireEvent.submit(input.closest('form')!);

  await act(async () => {
    for (let i = 0; i < 8; i += 1) {
      await Promise.resolve();
    }
  });
}

describe('KioskPage', () => {
  it('shows the initial idle screen', () => {
    render(<KioskPage />);

    const input = screen.getByLabelText('Library ID Barcode');
    expect(input).toBe(document.activeElement);

    expect(screen.getByRole('heading', { name: 'Scan Your Library ID' })).toBeTruthy();

    expect(screen.getByText('Waiting for barcode scan...')).toBeTruthy();
  });

  it('displays the number of pending offline scans on initial load', async () => {
    mockGetPendingScanCount.mockResolvedValue(3);

    render(<KioskPage />);

    expect(await screen.findByText('Pending offline scans on this kiosk: 3')).toBeTruthy();
  });

  it('updates the pending scan count after saving an offline scan', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    mockGetPendingScanCount.mockResolvedValueOnce(0).mockResolvedValueOnce(1);

    render(<KioskPage />);

    await submitBarcode();

    expect(screen.getByText('Pending offline scans on this kiosk: 1')).toBeTruthy();

    expect(mockEnqueueScanRequest).toHaveBeenCalledTimes(1);
    expect(mockSyncPendingScans).not.toHaveBeenCalled();
  });

  it('refreshes the pending scan count after successful synchronization', async () => {
    mockGetPendingScanCount
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);

    mockScanLibraryId.mockResolvedValue({
      outcome: 'WELCOME',
      attendanceAction: 'ENTRY',
      person,
      scannedAt,
    });

    render(<KioskPage />);

    await submitBarcode();

    expect(mockGetPendingScanCount).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('heading', { name: 'WELCOME!' })).toBeTruthy();

    expect(screen.queryByText('Pending offline scans on this kiosk: 1')).toBeNull();
  });

  it.each([
    [
      'WELCOME',
      {
        outcome: 'WELCOME',
        attendanceAction: 'ENTRY',
        person,
        scannedAt,
      },
      'WELCOME!',
    ],
    [
      'GOODBYE',
      {
        outcome: 'GOODBYE',
        attendanceAction: 'EXIT',
        person,
        scannedAt,
      },
      'GOODBYE!',
    ],
    [
      'INVALID_ID',
      {
        outcome: 'INVALID_ID',
        scannedAt,
      },
      'INVALID ID',
    ],
    [
      'INACTIVE_ID',
      {
        outcome: 'INACTIVE_ID',
        person,
        scannedAt,
      },
      'INACTIVE ID',
    ],
    [
      'ALREADY_LOGGED',
      {
        outcome: 'ALREADY_LOGGED',
        person,
        scannedAt,
      },
      'ALREADY LOGGED',
    ],
  ])('displays the correct %s result', async (_name, response, heading) => {
    mockScanLibraryId.mockResolvedValue(response);

    render(<KioskPage />);

    await submitBarcode();

    expect(mockEnqueueScanRequest).toHaveBeenCalledTimes(1);
    expect(mockSyncPendingScans).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: heading })).toBeTruthy();

    const announcements: Record<string, string> = {
      WELCOME: 'Entry recorded successfully.',
      GOODBYE: 'Exit recorded successfully.',
      INVALID_ID: 'Invalid library ID. Please try again.',
      INACTIVE_ID: 'This library ID is inactive.',
      ALREADY_LOGGED: 'This scan was already recorded.',
    };

    expect(screen.getByRole('status').textContent).toBe(announcements[_name]);
    if (_name === 'INVALID_ID' || _name === 'INACTIVE_ID') {
      expect(screen.queryByText(person.firstName)).toBeNull();
      expect(screen.queryByText(person.department)).toBeNull();
    }
    expect(mockEnqueueScanRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        scanId: expect.any(String),
        barcode: 'STUDENT-001',
        scannedAt: expect.any(String),
      }),
    );

    expect(mockEnqueueScanRequest.mock.invocationCallOrder[0]).toBeLessThan(
      mockScanLibraryId.mock.invocationCallOrder[0],
    );
  });

  it('displays the student first name and department', async () => {
    mockScanLibraryId.mockResolvedValue({
      outcome: 'WELCOME',
      attendanceAction: 'ENTRY',
      person,
      scannedAt,
    });

    render(<KioskPage />);

    await submitBarcode();

    expect(screen.getByText('Aarav')).toBeTruthy();
    expect(screen.getByText('Computer Engineering')).toBeTruthy();
  });

  it('trims whitespace around a barcode before saving and submitting it', async () => {
    mockScanLibraryId.mockResolvedValue({
      outcome: 'WELCOME',
      attendanceAction: 'ENTRY',
      person,
      scannedAt,
    });

    render(<KioskPage />);

    await submitBarcode('  STUDENT-001  ');

    expect(mockEnqueueScanRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        barcode: 'STUDENT-001',
      }),
    );

    expect(mockScanLibraryId).toHaveBeenCalledWith(
      expect.objectContaining({
        barcode: 'STUDENT-001',
      }),
    );
  });

  it('displays an error when the API request fails', async () => {
    mockScanLibraryId.mockRejectedValue(new Error('Network unavailable'));

    render(<KioskPage />);

    await submitBarcode();

    expect(screen.getByRole('heading', { name: 'OFFLINE — SCAN SAVED' })).toBeTruthy();
    expect(mockEnqueueScanRequest).toHaveBeenCalledTimes(1);
    expect(mockScanLibraryId).toHaveBeenCalledTimes(1);
  });

  it('saves a scan locally when the browser is offline without claiming attendance was recorded', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    mockEnqueueScanRequest.mockResolvedValue({
      id: 'offline-scan-1',
      barcode: 'STUDENT-001',
      scannedAt,
      status: 'PENDING',
      attempts: 0,
    });

    render(<KioskPage />);

    await submitBarcode();

    expect(mockEnqueueScanRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        barcode: 'STUDENT-001',
        scanId: expect.any(String),
        scannedAt: expect.any(String),
      }),
    );

    expect(mockSyncPendingScans).not.toHaveBeenCalled();
    expect(mockScanLibraryId).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'OFFLINE — SCAN SAVED' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Scan saved locally. Attendance is not confirmed.',
    );
    expect(screen.getByText(/Attendance has not been confirmed/)).toBeTruthy();
  });

  it('shows an error if saving an offline scan fails', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    mockEnqueueScanRequest.mockRejectedValue(new Error('Storage unavailable'));

    render(<KioskPage />);

    await submitBarcode();

    expect(screen.getByRole('heading', { name: 'SCAN FAILED' })).toBeTruthy();
    expect(mockSyncPendingScans).not.toHaveBeenCalled();
    expect(mockScanLibraryId).not.toHaveBeenCalled();
  });

  it('rejects an empty barcode without saving or submitting a scan', async () => {
    render(<KioskPage />);

    const input = screen.getByRole('textbox');
    const form = input.closest('form');

    expect(form).not.toBeNull();

    fireEvent.submit(form!);

    expect(screen.getByRole('heading', { name: 'SCAN FAILED' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Scan failed. Please try again.');
    expect(mockEnqueueScanRequest).not.toHaveBeenCalled();
    expect(mockSyncPendingScans).not.toHaveBeenCalled();
    expect(mockScanLibraryId).not.toHaveBeenCalled();
  });

  it('rejects a whitespace-only barcode without saving or submitting a scan', async () => {
    render(<KioskPage />);

    const input = screen.getByRole('textbox');
    const form = input.closest('form');

    expect(form).not.toBeNull();

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.submit(form!);

    expect(screen.getByRole('heading', { name: 'SCAN FAILED' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Scan failed. Please try again.');
    expect(mockEnqueueScanRequest).not.toHaveBeenCalled();
    expect(mockSyncPendingScans).not.toHaveBeenCalled();
    expect(mockScanLibraryId).not.toHaveBeenCalled();
  });

  it('returns to the idle screen after two seconds', async () => {
    vi.useFakeTimers();

    mockScanLibraryId.mockResolvedValue({
      outcome: 'WELCOME',
      attendanceAction: 'ENTRY',
      person,
      scannedAt,
    });

    render(<KioskPage />);
    expect(navigator.onLine).toBe(true);

    await submitBarcode();

    expect(screen.getByRole('heading', { name: 'WELCOME!' })).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(screen.getByRole('heading', { name: 'Scan Your Library ID' })).toBeTruthy();

    expect(screen.getByText('Waiting for barcode scan...')).toBeTruthy();
    const input = screen.getByLabelText('Library ID Barcode');
    expect(input).toBe(document.activeElement);

    await submitBarcode('STUDENT-002');

    expect(mockEnqueueScanRequest).toHaveBeenCalledTimes(2);
    expect(mockScanLibraryId).toHaveBeenCalledTimes(2);

    expect(mockEnqueueScanRequest).toHaveBeenLastCalledWith(
      expect.objectContaining({
        barcode: 'STUDENT-002',
      }),
    );
  });

  it('prevents duplicate submissions while a request is processing', async () => {
    let resolveRequest!: (response: KioskScanResponse) => void;

    mockScanLibraryId.mockReturnValue(
      new Promise<KioskScanResponse>((resolve) => {
        resolveRequest = resolve;
      }),
    );

    render(<KioskPage />);
    expect(navigator.onLine).toBe(true);

    const input = screen.getByLabelText('Library ID Barcode');
    const form = input.closest('form')!;

    fireEvent.change(input, {
      target: { value: 'STUDENT-001' },
    });

    fireEvent.submit(form);
    fireEvent.submit(form);

    await act(async () => {
      for (let i = 0; i < 8; i += 1) {
        await Promise.resolve();
      }
    });

    expect(mockEnqueueScanRequest).toHaveBeenCalledTimes(1);
    expect(mockSyncPendingScans).toHaveBeenCalledTimes(1);
    expect(mockScanLibraryId).toHaveBeenCalledTimes(1);

    expect(screen.getByRole('heading', { name: 'Processing Scan...' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Processing scan. Please wait.');

    await act(async () => {
      resolveRequest({
        outcome: 'WELCOME',
        attendanceAction: 'ENTRY',
        person,
        scannedAt,
      });
    });

    expect(screen.getByRole('heading', { name: 'WELCOME!' })).toBeTruthy();
  });

  it('updates the kiosk status when connectivity is lost', () => {
    render(<KioskPage />);

    expect(screen.getByText('Waiting for barcode scan...')).toBeTruthy();

    act(() => {
      Object.defineProperty(navigator, 'onLine', {
        configurable: true,
        value: false,
      });

      window.dispatchEvent(new Event('offline'));
    });

    expect(screen.getByText('Offline — scans will be saved locally.')).toBeTruthy();
  });

  it('updates the kiosk status when connectivity is restored without automatically syncing', () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    render(<KioskPage />);

    expect(screen.getByText('Offline — scans will be saved locally.')).toBeTruthy();

    act(() => {
      Object.defineProperty(navigator, 'onLine', {
        configurable: true,
        value: true,
      });

      window.dispatchEvent(new Event('online'));
    });

    expect(screen.getByText('Waiting for barcode scan...')).toBeTruthy();
    expect(mockSyncPendingScans).not.toHaveBeenCalled();
    expect(mockScanLibraryId).not.toHaveBeenCalled();
  });
});
