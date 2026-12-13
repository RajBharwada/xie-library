import { describe, expect, it, vi } from 'vitest';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

import { PostgresStaffRepository } from '../../src/auth/repositories/postgres-staff.repository.js';

import { PostgresSessionRepository } from '../../src/auth/repositories/postgres-session.repository.js';

import type { SessionRecord } from '../../src/auth/repositories/session.repository.js';

const staffId = '550e8400-e29b-41d4-a716-446655440000';

const hash = 'a'.repeat(64);

const createdAt = new Date('2026-01-01T00:00:00.000Z');

const now = new Date('2026-01-01T00:10:00.000Z');

const cutoff = new Date(now.getTime() - 30 * 60 * 1000);

const expiresAt = new Date(createdAt.getTime() + 12 * 60 * 60 * 1000);

const staffRow = {
  id: staffId,
  xie_id: 'TEST-STAFF',
  full_name: 'Synthetic Staff',
  email: 'faculty-test@xavier.ac.in',
  role: 'faculty',
  is_active: true,
  person_is_active: true,
  totp_secret_encrypted: null,
  created_at: createdAt,
};

const session: SessionRecord = {
  idHash: hash,
  staffId,
  createdAt,
  lastSeen: createdAt,
  expiresAt,
  ip: '127.0.0.1',
  userAgent: 'Synthetic test client',
};

const sessionRow = {
  id_hash: hash,
  staff_id: staffId,
  created_at: createdAt,
  last_seen: createdAt,
  expires_at: expiresAt,
  ip: session.ip,
  user_agent: session.userAgent,
};

function fixture() {
  const query = vi.fn();

  const database = {
    query,
  } as DatabaseQueryable;

  return {
    query,
    staff: new PostgresStaffRepository(database),
    sessions: new PostgresSessionRepository(database),
  };
}

describe('PostgreSQL staff repository', () => {
  it('normalizes email and returns the canonical staff record', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [staffRow], rowCount: 1 });

    const result = await f.staff.findByEmail(' FACULTY-TEST@XAVIER.AC.IN ');

    expect(result?.id).toBe(staffId);
    expect(result?.isActive).toBe(true);
    expect(result?.personIsActive).toBe(true);

    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('WHERE s.email = $1'), [
      staffRow.email,
    ]);
  });

  it('returns null for missing staff', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [], rowCount: 0 });

    await expect(f.staff.findById(staffId)).resolves.toBeNull();
  });

  it('rejects malformed lookup identifiers without querying', async () => {
    const f = fixture();

    await expect(f.staff.findById('invalid')).resolves.toBeNull();

    await expect(f.staff.findByEmail('invalid')).resolves.toBeNull();

    expect(f.query).not.toHaveBeenCalled();
  });

  it('preserves inactive account state', async () => {
    const f = fixture();

    f.query.mockResolvedValue({
      rows: [{ ...staffRow, is_active: false }],
      rowCount: 1,
    });

    expect((await f.staff.findById(staffId))?.isActive).toBe(false);
  });

  it('maps the encrypted envelope without decrypting it', async () => {
    const f = fixture();

    const envelope = 'v1:synthetic-test-envelope';

    f.query.mockResolvedValue({
      rows: [
        {
          ...staffRow,
          role: 'admin',
          totp_secret_encrypted: envelope,
        },
      ],
      rowCount: 1,
    });

    expect((await f.staff.findById(staffId))?.totpSecretEncrypted).toBe(envelope);

    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('convert_from('), [staffId]);
  });

  it('rejects malformed persisted roles', async () => {
    const f = fixture();

    f.query.mockResolvedValue({
      rows: [{ ...staffRow, role: 'student' }],
      rowCount: 1,
    });

    await expect(f.staff.findById(staffId)).rejects.toThrow();
  });

  it('rejects mismatched persisted identity', async () => {
    const f = fixture();

    f.query.mockResolvedValue({
      rows: [{ ...staffRow, email: 'other@xavier.ac.in' }],
      rowCount: 1,
    });

    await expect(f.staff.findByEmail(staffRow.email)).rejects.toThrow();
  });
});

describe('PostgreSQL session repository', () => {
  it('creates a hashed session for an active account', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [], rowCount: 1 });

    await expect(f.sessions.create(session)).resolves.toBeUndefined();

    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('AND p.is_active = TRUE'), [
      hash,
      staffId,
      createdAt,
      createdAt,
      expiresAt,
      session.ip,
      session.userAgent,
    ]);
  });

  it('rejects creation when the account is unavailable', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [], rowCount: 0 });

    await expect(f.sessions.create(session)).rejects.toThrow();
  });

  it('rejects invalid lifetime before accessing the database', async () => {
    const f = fixture();

    await expect(
      f.sessions.create({
        ...session,
        expiresAt: new Date(expiresAt.getTime() + 1000),
      }),
    ).rejects.toThrow();

    expect(f.query).not.toHaveBeenCalled();
  });

  it('rejects malformed hashes before accessing the database', async () => {
    const f = fixture();

    await expect(f.sessions.findByHash('raw-token')).rejects.toThrow();

    expect(f.query).not.toHaveBeenCalled();
  });

  it('maps persisted session data', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [sessionRow], rowCount: 1 });

    await expect(f.sessions.findByHash(hash)).resolves.toEqual(session);
  });

  it('returns null for a revoked or missing session', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [], rowCount: 0 });

    await expect(f.sessions.findByHash(hash)).resolves.toBeNull();
  });

  it('updates activity without moving the timestamp backwards', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [], rowCount: 1 });

    await expect(f.sessions.touchIfValid(hash, now, cutoff)).resolves.toBe(true);

    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('GREATEST('), [hash, now, cutoff]);
  });

  it('rejects activity when the session is no longer valid', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [], rowCount: 0 });

    await expect(f.sessions.touchIfValid(hash, now, cutoff)).resolves.toBe(false);
  });

  it('rejects an invalid idle cutoff', async () => {
    const f = fixture();

    await expect(f.sessions.touchIfValid(hash, now, createdAt)).rejects.toThrow();

    expect(f.query).not.toHaveBeenCalled();
  });

  it('revokes a session by its hash', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [], rowCount: 1 });

    await f.sessions.deleteByHash(hash);

    expect(f.query).toHaveBeenCalledWith('DELETE FROM public.sessions WHERE id_hash = $1', [hash]);
  });

  it('revokes all sessions belonging to one staff account', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [], rowCount: 3 });

    await expect(f.sessions.deleteByStaffId(staffId)).resolves.toBe(3);
  });

  it('cleans up expired and idle sessions', async () => {
    const f = fixture();

    f.query.mockResolvedValue({ rows: [], rowCount: 4 });

    await expect(f.sessions.deleteExpired(now, cutoff)).resolves.toBe(4);

    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('OR last_seen <='), [now, cutoff]);
  });
});
