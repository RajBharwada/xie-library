
// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Dashboard from '../Dashboard';
import ManualEntryDashboard from '../ManualEntryDashboard';

beforeEach(() => {
  vi.stubEnv('DEV', false);
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('Production dashboard availability', () => {
  it('shows analytics unavailable in production', () => {
    render(<Dashboard />);

    expect(
      screen.getByRole('heading', { name: /analytics unavailable/i }),
    ).toBeTruthy();
  });

  it('shows manual entry unavailable in production', () => {
    render(<ManualEntryDashboard />);

    expect(
      screen.getByRole('heading', { name: /manual entry unavailable/i }),
    ).toBeTruthy();
  });

  it('does not expose demo attendance controls in production', () => {
    render(<ManualEntryDashboard />);

    expect(screen.queryByRole('button', { name: /append/i })).toBeNull();
    expect(screen.queryByText(/demo mode/i)).toBeNull();
  });
});
