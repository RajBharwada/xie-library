// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

import type { KioskScanResponse } from '@xie-library/shared';

const {
  mockScanLibraryId,
  mockEnqueueScan,
  mockGetPendingScanCount,
} = vi.hoisted(() => ({
  mockScanLibraryId: vi.fn(),
  mockEnqueueScan: vi.fn(),
  mockGetPendingScanCount: vi.fn(),
}));

vi.mock('../src/kiosk/kioskApi', () => ({
  scanLibraryId: mockScanLibraryId,
}));

vi.mock('../src/kiosk/offline/scanQueue', () => ({
  enqueueScan: mockEnqueueScan,
  getPendingScanCount: mockGetPendingScanCount,
}));

import { KioskPage } from '../src/kiosk/KioskPage';

const scannedAt = '2026-12-10T10:00:00.000Z';

const person = {
  firstName: 'Aarav',
  department: 'Computer Engineering',
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: true,
  });
});

mockGetPendingScanCount.mockResolvedValue(0);

async function submitBarcode(barcode = 'STUDENT-001') {
  const input = screen.getByLabelText('Library ID Barcode');

  fireEvent.change(input, {
    target: { value: barcode },
  });

  fireEvent.submit(input.closest('form')!);

  await act(async () => {
    await Promise.resolve();
  });
}

describe('KioskPage', () => {
  it('shows the initial idle screen', () => {
    render(<KioskPage />);

    expect(
      screen.getByRole('heading', { name: 'Scan Your Library ID' }),
    ).toBeTruthy();

    expect(screen.getByText('Waiting for barcode scan...')).toBeTruthy();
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

    expect(
      screen.getByRole('heading', { name: heading }),
    ).toBeTruthy();

    expect(mockScanLibraryId).toHaveBeenCalledWith('STUDENT-001');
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

  it('displays an error when the API request fails', async () => {
    mockScanLibraryId.mockRejectedValue(new Error('Network unavailable'));

    render(<KioskPage />);

    await submitBarcode();

    expect(
      screen.getByRole('heading', { name: 'SCAN FAILED' }),
    ).toBeTruthy();

    expect(screen.getByText('Please scan again.')).toBeTruthy();
  });

  it('saves a scan locally when the browser is offline without claiming attendance was recorded', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    mockEnqueueScan.mockResolvedValue({
      id: 'offline-scan-1',
      barcode: 'STUDENT-001',
      scannedAt,
      status: 'PENDING',
      attempts: 0,
    });

    render(<KioskPage />);

    await submitBarcode();

    expect(mockEnqueueScan).toHaveBeenCalledWith('STUDENT-001');
    expect(mockScanLibraryId).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: 'OFFLINE — SCAN SAVED' }),
    ).toBeTruthy();
    expect(
      screen.getByText(/Attendance has not been confirmed/),
    ).toBeTruthy();
  });

  it('shows an error if saving an offline scan fails', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    mockEnqueueScan.mockRejectedValue(new Error('Storage unavailable'));

    render(<KioskPage />);

    await submitBarcode();

    expect(
      screen.getByRole('heading', { name: 'SCAN FAILED' }),
    ).toBeTruthy();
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

    await submitBarcode();

    expect(
      screen.getByRole('heading', { name: 'WELCOME!' }),
    ).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(
      screen.getByRole('heading', { name: 'Scan Your Library ID' }),
    ).toBeTruthy();

    expect(
      screen.getByText('Waiting for barcode scan...'),
    ).toBeTruthy();
  });

  it('prevents duplicate submissions while a request is processing', async () => {
    let resolveRequest!: (response: KioskScanResponse) => void;

    mockScanLibraryId.mockReturnValue(
      new Promise<KioskScanResponse>((resolve) => {
        resolveRequest = resolve;
      }),
    );

    render(<KioskPage />);

    const input = screen.getByLabelText('Library ID Barcode');
    const form = input.closest('form')!;

    fireEvent.change(input, {
      target: { value: 'STUDENT-001' },
    });

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(mockScanLibraryId).toHaveBeenCalledTimes(1);

    expect(
      screen.getByRole('heading', { name: 'Processing Scan...' }),
    ).toBeTruthy();

    await act(async () => {
      resolveRequest({
        outcome: 'WELCOME',
        attendanceAction: 'ENTRY',
        person,
        scannedAt,
      });
    });

    expect(
      screen.getByRole('heading', { name: 'WELCOME!' }),
    ).toBeTruthy();
  });
});
