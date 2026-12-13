import { describe, expect, it, vi } from 'vitest';

import { hashToken } from '../../src/auth/crypto/tokens.js';

import type { StaffRecord } from '../../src/auth/repositories/staff.repository.js';
import type { SessionRepository } from '../../src/auth/repositories/session.repository.js';

import {
  createStaffSession,
  type SessionCreationInput,
} from '../../src/auth/services/session-creation.service.js';

function fixture() {
  const now = new Date('2026-01-01T10:00:00.000Z');

  const staff: StaffRecord = {
    id: '12345678-1234-4234-8234-123456789abc',
    xieId: 'TEST-FACULTY-001',
    fullName: 'Test Faculty',
    email: 'faculty@xavier.ac.in',
    role: 'faculty',
    isActive: true,
    personIsActive: true,
    totpSecretEncrypted: null,
    createdAt: new Date('2025-01-01T00:00:00.000Z'),
  };

  const create = vi.fn<SessionRepository['create']>().mockResolvedValue(undefined);

  const repository: SessionRepository = {
    create,
    findByHash: vi.fn(),
    touchIfValid: vi.fn(),
    deleteByHash: vi.fn(),
    deleteByStaffId: vi.fn(),
    deleteExpired: vi.fn(),
  };

  const input: SessionCreationInput = {
    staff,
    now,
    ip: '192.0.2.10',
    userAgent: 'Test Browser',
  };

  return { repository, create, input, staff, now };
}

describe('Transaction-bound staff session creation', () => {
  it('persists only the token hash', async () => {
    const f = fixture();

    const result = await createStaffSession(f.repository, f.input);

    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    expect(f.create).toHaveBeenCalledWith({
      idHash: hashToken(result.token),
      staffId: f.staff.id,
      createdAt: f.now,
      lastSeen: f.now,
      expiresAt: new Date(f.now.getTime() + 43200000),
      ip: f.input.ip,
      userAgent: f.input.userAgent,
    });

    expect(JSON.stringify(f.create.mock.calls)).not.toContain(result.token);
  });

  it('generates independent session tokens', async () => {
    const f = fixture();

    const first = await createStaffSession(f.repository, f.input);
    const second = await createStaffSession(f.repository, f.input);

    expect(first.token).not.toBe(second.token);
  });

  it('returns the absolute expiration boundary', async () => {
    const f = fixture();

    const result = await createStaffSession(f.repository, f.input);

    expect(result.expiresAt.getTime() - f.now.getTime()).toBe(43200000);
  });

  it.each(['isActive', 'personIsActive'] as const)(
    'rejects inactive eligibility: %s',
    async (field) => {
      const f = fixture();

      f.staff[field] = false;

      await expect(createStaffSession(f.repository, f.input)).rejects.toThrow(
        'Session account is ineligible',
      );

      expect(f.create).not.toHaveBeenCalled();
    },
  );

  it('rejects invalid timestamps', async () => {
    const f = fixture();

    f.input.now = new Date(Number.NaN);

    await expect(createStaffSession(f.repository, f.input)).rejects.toThrow(
      'Invalid session creation timestamp',
    );

    expect(f.create).not.toHaveBeenCalled();
  });

  it('rejects invalid client addresses', async () => {
    const f = fixture();

    f.input.ip = 'invalid-ip';

    await expect(createStaffSession(f.repository, f.input)).rejects.toThrow(
      'Invalid session client address',
    );

    expect(f.create).not.toHaveBeenCalled();
  });

  it('rejects unsafe client metadata', async () => {
    const f = fixture();

    f.input.userAgent = 'invalid\u0000metadata';

    await expect(createStaffSession(f.repository, f.input)).rejects.toThrow(
      'Invalid session client metadata',
    );

    expect(f.create).not.toHaveBeenCalled();
  });

  it('accepts absent optional metadata', async () => {
    const f = fixture();

    f.input.ip = null;
    f.input.userAgent = null;

    await createStaffSession(f.repository, f.input);

    expect(f.create).toHaveBeenCalledWith(
      expect.objectContaining({
        ip: null,
        userAgent: null,
      }),
    );
  });

  it('propagates persistence failure without returning a token', async () => {
    const f = fixture();

    f.create.mockRejectedValueOnce(new Error('Injected session persistence failure'));

    await expect(createStaffSession(f.repository, f.input)).rejects.toThrow(
      'Injected session persistence failure',
    );
  });
});
