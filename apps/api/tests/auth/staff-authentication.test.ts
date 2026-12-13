import { describe, expect, it, vi } from 'vitest';

import { generateToken, hashToken } from '../../src/auth/crypto/tokens.js';

import { StaffAuthenticationService } from '../../src/auth/services/staff-authentication.service.js';

import type { AuthTransactionDatabase } from '../../src/auth/repositories/postgres-otp.repository.js';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

const staffId = '12345678-1234-4234-8234-123456789abc';

const now = new Date('2026-01-01T10:00:00.000Z');

function fixture() {
  const token = generateToken();

  const query = vi.fn();

  const outerQuery = vi.fn();

  const transaction = vi.fn(
    async (operation: (transaction: DatabaseQueryable) => Promise<unknown>) =>
      operation({
        query,
      } as unknown as DatabaseQueryable),
  );

  const database = {
    query: outerQuery,
    transaction,
  } as unknown as AuthTransactionDatabase;

  const staff = {
    id: staffId,
    xie_id: 'TEST-FACULTY-001',
    full_name: 'Test Faculty',
    email: 'faculty@xavier.ac.in',
    role: 'faculty',
    is_active: true,
    person_is_active: true,
    totp_secret_encrypted: null,
    created_at: new Date('2025-01-01T00:00:00.000Z'),
  };

  const createdAt = new Date(now.getTime() - 3600000);

  const session = {
    id_hash: hashToken(token),
    staff_id: staffId,
    created_at: createdAt,
    last_seen: new Date(now.getTime() - 1000),
    expires_at: new Date(createdAt.getTime() + 43200000),
    ip: null,
    user_agent: null,
  };

  const service = new StaffAuthenticationService(database, {
    allowedDomains: ['xavier.ac.in'],
  });

  function prepare() {
    query
      .mockResolvedValueOnce({
        rows: [session],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [staff],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [staff],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ now }],
        rowCount: 1,
      });
  }

  return {
    token,
    query,
    outerQuery,
    transaction,
    service,
    session,
    staff,
    prepare,
  };
}

describe('Staff session authentication', () => {
  it('rejects malformed session tokens', async () => {
    const f = fixture();

    expect(await f.service.authenticate('invalid')).toBeNull();

    expect(f.transaction).not.toHaveBeenCalled();
  });

  it('rejects an unknown session', async () => {
    const f = fixture();

    f.query.mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
    });

    expect(await f.service.authenticate(f.token)).toBeNull();
  });

  it('authenticates a valid session and updates activity', async () => {
    const f = fixture();

    f.prepare();

    f.query.mockResolvedValueOnce({
      rows: [],
      rowCount: 1,
    });

    const result = await f.service.authenticate(f.token);

    expect(result).toEqual({
      staff: {
        id: staffId,
        xieId: f.staff.xie_id,
        fullName: f.staff.full_name,
        email: f.staff.email,
        role: 'faculty',
      },
      sessionIdHash: hashToken(f.token),
    });

    expect(f.query.mock.calls[4]?.[0]).toContain('UPDATE public.sessions');

    expect(f.query.mock.calls[4]?.[1]).toEqual([
      hashToken(f.token),
      now,
      new Date(now.getTime() - 1800000),
    ]);
  });

  it('rejects an idle session at the exact timeout boundary', async () => {
    const f = fixture();

    f.session.last_seen = new Date(now.getTime() - 1800000);

    f.prepare();

    expect(await f.service.authenticate(f.token)).toBeNull();

    expect(f.query).toHaveBeenCalledTimes(4);
  });

  it('rejects a session at the absolute expiration boundary', async () => {
    const f = fixture();

    f.session.created_at = new Date(now.getTime() - 43200000);

    f.session.expires_at = now;

    f.prepare();

    expect(await f.service.authenticate(f.token)).toBeNull();

    expect(f.query).toHaveBeenCalledTimes(4);
  });

  it.each(['is_active', 'person_is_active'] as const)(
    'rejects inactive eligibility: %s',
    async (field) => {
      const f = fixture();

      f.staff[field] = false;

      f.prepare();

      expect(await f.service.authenticate(f.token)).toBeNull();

      expect(f.query).toHaveBeenCalledTimes(3);
    },
  );

  it('rejects a session revoked before activity update', async () => {
    const f = fixture();

    f.prepare();

    f.query.mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
    });

    expect(await f.service.authenticate(f.token)).toBeNull();
  });

  it('revokes a session using only its hash', async () => {
    const f = fixture();

    f.outerQuery.mockResolvedValueOnce({
      rows: [],
      rowCount: 1,
    });

    await f.service.logout(f.token);

    expect(f.outerQuery).toHaveBeenCalledWith('DELETE FROM public.sessions WHERE id_hash = $1', [
      hashToken(f.token),
    ]);
  });

  it('treats malformed logout credentials as absent', async () => {
    const f = fixture();

    await f.service.logout('invalid');

    expect(f.outerQuery).not.toHaveBeenCalled();
  });
});
