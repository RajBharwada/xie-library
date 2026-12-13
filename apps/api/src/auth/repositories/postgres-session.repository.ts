import type { QueryResultRow } from 'pg';

import type { DatabaseQueryable } from '../../lib/database/query.js';

import type { SessionRecord, SessionRepository } from './session.repository.js';

interface SessionRow extends QueryResultRow {
  id_hash: string;
  staff_id: string;
  created_at: Date;
  last_seen: Date;
  expires_at: Date;
  ip: string | null;
  user_agent: string | null;
}

const HASH_PATTERN = /^[0-9a-f]{64}$/;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ABSOLUTE_LIFETIME_MS = 12 * 60 * 60 * 1000;

const IDLE_LIFETIME_MS = 30 * 60 * 1000;

function assertHash(value: string): void {
  if (!HASH_PATTERN.test(value)) {
    throw new Error('Invalid session hash');
  }
}

function assertDate(value: Date): void {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('Invalid session timestamp');
  }
}

function assertStaffId(value: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new Error('Invalid session staff identity');
  }
}

function assertSession(record: SessionRecord): void {
  assertHash(record.idHash);
  assertStaffId(record.staffId);
  assertDate(record.createdAt);
  assertDate(record.lastSeen);
  assertDate(record.expiresAt);

  if (
    record.lastSeen.getTime() < record.createdAt.getTime() ||
    record.lastSeen.getTime() >= record.expiresAt.getTime() ||
    record.expiresAt.getTime() - record.createdAt.getTime() !== ABSOLUTE_LIFETIME_MS
  ) {
    throw new Error('Invalid session lifetime');
  }

  if (record.ip !== null && typeof record.ip !== 'string') {
    throw new Error('Invalid session IP');
  }

  if (
    record.userAgent !== null &&
    (typeof record.userAgent !== 'string' || [...record.userAgent].length > 2048)
  ) {
    throw new Error('Invalid session user agent');
  }
}

function assertIdleCutoff(now: Date, cutoff: Date): void {
  assertDate(now);
  assertDate(cutoff);

  if (now.getTime() - cutoff.getTime() !== IDLE_LIFETIME_MS) {
    throw new Error('Invalid session idle cutoff');
  }
}

function mapSession(row: SessionRow): SessionRecord {
  const record: SessionRecord = {
    idHash: row.id_hash,
    staffId: row.staff_id,
    createdAt: row.created_at,
    lastSeen: row.last_seen,
    expiresAt: row.expires_at,
    ip: row.ip,
    userAgent: row.user_agent,
  };

  assertSession(record);

  return record;
}

export class PostgresSessionRepository implements SessionRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  async create(session: SessionRecord): Promise<void> {
    assertSession(session);

    if (session.createdAt.getTime() !== session.lastSeen.getTime()) {
      throw new Error('Invalid initial session activity');
    }

    const result = await this.database.query(
      `
        INSERT INTO public.sessions (
          id_hash,
          staff_id,
          created_at,
          last_seen,
          expires_at,
          ip,
          user_agent
        )
        SELECT
          $1,
          s.id,
          $3::timestamptz,
          $4::timestamptz,
          $5::timestamptz,
          $6::inet,
          $7
        FROM public.staff AS s
        JOIN public.people AS p
          ON p.xie_id = s.xie_id
        WHERE s.id = $2::uuid
          AND s.is_active = TRUE
          AND p.is_active = TRUE
      `,
      [
        session.idHash,
        session.staffId,
        session.createdAt,
        session.lastSeen,
        session.expiresAt,
        session.ip,
        session.userAgent,
      ],
    );

    if (result.rowCount !== 1) {
      throw new Error('Session creation rejected');
    }
  }

  async findByHash(idHash: string): Promise<SessionRecord | null> {
    assertHash(idHash);

    const result = await this.database.query<SessionRow>(
      `
        SELECT
          id_hash,
          staff_id,
          created_at,
          last_seen,
          expires_at,
          host(ip) AS ip,
          user_agent
        FROM public.sessions
        WHERE id_hash = $1
      `,
      [idHash],
    );

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];

    if (result.rows.length !== 1 || row === undefined || row.id_hash !== idHash) {
      throw new Error('Unexpected session lookup result');
    }

    return mapSession(row);
  }

  async touchIfValid(idHash: string, now: Date, idleCutoff: Date): Promise<boolean> {
    assertHash(idHash);
    assertIdleCutoff(now, idleCutoff);

    const result = await this.database.query(
      `
        UPDATE public.sessions AS session
        SET last_seen = GREATEST(
          session.last_seen,
          $2::timestamptz
        )
        FROM public.staff AS staff
        JOIN public.people AS person
          ON person.xie_id = staff.xie_id
        WHERE session.id_hash = $1
          AND session.staff_id = staff.id
          AND staff.is_active = TRUE
          AND person.is_active = TRUE
          AND session.created_at <= $2::timestamptz
          AND session.expires_at > $2::timestamptz
          AND session.last_seen > $3::timestamptz
      `,
      [idHash, now, idleCutoff],
    );

    if (result.rowCount === 0) {
      return false;
    }

    if (result.rowCount !== 1) {
      throw new Error('Unexpected session activity result');
    }

    return true;
  }

  async deleteByHash(idHash: string): Promise<void> {
    assertHash(idHash);

    await this.database.query('DELETE FROM public.sessions WHERE id_hash = $1', [idHash]);
  }

  async deleteByStaffId(staffId: string): Promise<number> {
    assertStaffId(staffId);

    const result = await this.database.query(
      'DELETE FROM public.sessions WHERE staff_id = $1::uuid',
      [staffId],
    );

    return result.rowCount ?? 0;
  }

  async deleteExpired(now: Date, idleCutoff: Date): Promise<number> {
    assertIdleCutoff(now, idleCutoff);

    const result = await this.database.query(
      `
        DELETE FROM public.sessions
        WHERE expires_at <= $1::timestamptz
          OR last_seen <= $2::timestamptz
      `,
      [now, idleCutoff],
    );

    return result.rowCount ?? 0;
  }
}
