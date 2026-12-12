// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import ManualEntryDashboard from '../../dev/DevelopmentManualEntryDashboard';

afterEach(() => {
  cleanup();
});

describe('ManualEntryDashboard', () => {
  it('appends a record using a valid institutional student ID', async () => {
    const user = userEvent.setup();
    render(<ManualEntryDashboard />);

    await user.type(
      await screen.findByLabelText(/student \/ faculty id or barcode/i),
      'DEV-STU-001',
    );
    await user.click(await screen.findByRole('button', { name: /append/i }));

    expect(await screen.findByText('Aarav Sharma', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText('DEV-STU-001')).toBeTruthy();
  });

  it('appends a record using a valid barcode', async () => {
    const user = userEvent.setup();
    render(<ManualEntryDashboard />);

    await user.type(await screen.findByLabelText(/student \/ faculty id or barcode/i), 'SYN-001');
    await user.click(await screen.findByRole('button', { name: /append/i }));

    expect(await screen.findByText('Aarav Sharma', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText('SYN-001')).toBeTruthy();
  });

  it('shows an error for an empty identifier', async () => {
    const user = userEvent.setup();
    render(<ManualEntryDashboard />);

    await user.click(await screen.findByRole('button', { name: /append/i }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/please enter/i);
  });

  it('shows an error for an unknown identifier', async () => {
    const user = userEvent.setup();
    render(<ManualEntryDashboard />);

    await user.type(
      await screen.findByLabelText(/student \/ faculty id or barcode/i),
      'UNKNOWN-999',
    );
    await user.click(await screen.findByRole('button', { name: /append/i }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/no matching/i);
  });

  it('filters appended records by student and faculty', async () => {
    const user = userEvent.setup();
    render(<ManualEntryDashboard />);

    const identifierInput = await screen.findByLabelText(/student \/ faculty id or barcode/i);
    const appendButton = await screen.findByRole('button', { name: /append/i });

    await user.type(identifierInput, 'DEV-STU-001');
    await user.click(appendButton);

    await user.type(identifierInput, 'DEV-FAC-001');
    await user.click(appendButton);

    const filter = await screen.findByLabelText('Filter:');

    await user.selectOptions(filter, 'Student');
    expect(screen.getByText('Aarav Sharma')).toBeTruthy();
    expect(screen.queryByText('Priya Nair')).toBeNull();

    await user.selectOptions(filter, 'Faculty');
    expect(screen.getByText('Priya Nair')).toBeTruthy();
    expect(screen.queryByText('Aarav Sharma')).toBeNull();
  });

  it('clearly identifies records as temporary demo data', async () => {
    render(<ManualEntryDashboard />);

    expect((await screen.findByRole('status')).textContent).toMatch(/demo mode/i);

    expect(screen.getByRole('heading', { name: /temporary demo entries/i })).toBeTruthy();
  });
});
