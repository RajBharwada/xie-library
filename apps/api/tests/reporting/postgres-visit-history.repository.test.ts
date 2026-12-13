import { describe, expect, it, vi } from 'vitest';

import { VisitsQuerySchema } from '@xie-library/shared';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

import { PostgresVisitHistoryRepository } from '../../src/reporting/repositories/postgres-visit-history.repository.js';

const filters = VisitsQuerySchema.parse({
  from: '2026-12-01',
  to: '2026-12-13',
  limit: 10,
});

const student = {
  id: '9007199254740993',
  xie_id: '000123',
  full_name: 'Synthetic Student',
  department: 'Computer Engineering',
  entry_at: '2026-12-12T18:30:00.123456Z',
  exit_at: '2026-12-12T19:30:00.654321Z',
  source: 'scan',
  mode: 'entry_exit',
  auto_closed: false,
  person_type: 'student',
  year: 2,
  division: 'A',
};

function setup(rows: unknown[] = []) {
  const query = vi.fn().mockResolvedValue({
    rows,
    rowCount: rows.length,
  });

  const database = {
    query,
  } as unknown as DatabaseQueryable;

  return {
    query,
    repository: new PostgresVisitHistoryRepository(database),
  };
}

describe('PostgresVisitHistoryRepository', () => {
  it('maps historical attendance records', async () => {
    const { repository } = setup([student]);

    expect(await repository.list(filters, null, null, 10)).toEqual([
      {
        id: student.id,
        xieId: '000123',
        fullName: 'Synthetic Student',
        department: 'Computer Engineering',
        entryAt: student.entry_at,
        exitAt: student.exit_at,
        source: 'scan',
        mode: 'entry_exit',
        autoClosed: false,
        personType: 'student',
        year: 2,
        division: 'A',
      },
    ]);
  });

  it('preserves bigint visit identifiers', async () => {
    const { repository } = setup([student]);

    const [visit] = await repository.list(filters, null, null, 10);

    expect(visit?.id).toBe('9007199254740993');
  });

  it('preserves microsecond timestamp precision', async () => {
    const { repository } = setup([student]);

    const [visit] = await repository.list(filters, null, null, 10);

    expect(visit?.entryAt).toBe(student.entry_at);
    expect(visit?.exitAt).toBe(student.exit_at);
  });

  it('uses IST reporting boundaries', async () => {
    const { repository, query } = setup();

    await repository.list(filters, null, null, 10);

    const [sql, parameters] = query.mock.calls[0]!;

    expect(sql).toContain("AT TIME ZONE 'Asia/Kolkata'");

    expect(sql).toContain('$2::date + 1');
    expect(parameters.slice(0, 2)).toEqual(['2026-12-01', '2026-12-13']);
  });

  it('uses historical academic attributes', async () => {
    const { repository, query } = setup();

    await repository.list(filters, null, null, 10);

    const [sql] = query.mock.calls[0]!;

    expect(sql).toContain('v.department');
    expect(sql).toContain('v.year');
    expect(sql).toContain('v.division');
    expect(sql).toContain('v.person_type');
    expect(sql).not.toContain('p.department');
    expect(sql).not.toContain('p.year');
    expect(sql).not.toContain('p.division');
  });

  it('binds all supported filters', async () => {
    const { repository, query } = setup();

    const filtered = VisitsQuerySchema.parse({
      ...filters,
      personType: 'student',
      department: 'Computer Engineering',
      year: 2,
      division: 'A',
      mode: 'entry_exit',
    });

    await repository.list(filtered, '000123', null, 11);

    expect(query.mock.calls[0]![1]).toEqual([
      filters.from,
      filters.to,
      'student',
      'Computer Engineering',
      2,
      'A',
      'entry_exit',
      '000123',
      null,
      null,
      11,
    ]);
  });

  it('binds exact pagination position', async () => {
    const { repository, query } = setup();

    await repository.list(
      filters,
      null,
      {
        entryAt: student.entry_at,
        id: student.id,
      },
      11,
    );

    const [sql, parameters] = query.mock.calls[0]!;

    expect(sql).toContain('ORDER BY v.entry_at DESC, v.id DESC');

    expect(parameters.slice(8)).toEqual([student.entry_at, student.id, 11]);
  });

  it('preserves automatically closed visits', async () => {
    const { repository } = setup([
      {
        ...student,
        exit_at: null,
        auto_closed: true,
      },
    ]);

    const [visit] = await repository.list(filters, null, null, 10);

    expect(visit?.exitAt).toBeNull();
    expect(visit?.autoClosed).toBe(true);
  });

  it('preserves open visits', async () => {
    const { repository } = setup([
      {
        ...student,
        exit_at: null,
        auto_closed: false,
      },
    ]);

    const [visit] = await repository.list(filters, null, null, 10);

    expect(visit?.exitAt).toBeNull();
    expect(visit?.autoClosed).toBe(false);
  });

  it('preserves entry-only visits', async () => {
    const { repository } = setup([
      {
        ...student,
        mode: 'entry_only',
        exit_at: null,
      },
    ]);

    const [visit] = await repository.list(filters, null, null, 10);

    expect(visit?.mode).toBe('entry_only');
    expect(visit?.exitAt).toBeNull();
  });

  it('maps faculty records', async () => {
    const { repository } = setup([
      {
        ...student,
        person_type: 'faculty',
        year: null,
        division: null,
      },
    ]);

    const [visit] = await repository.list(filters, null, null, 10);

    expect(visit?.personType).toBe('faculty');
    expect(visit?.year).toBeNull();
    expect(visit?.division).toBeNull();
  });

  it('returns empty results', async () => {
    const { repository } = setup();

    expect(await repository.list(filters, null, null, 10)).toEqual([]);
  });

  it.each([0, -1, 102, 1.5, NaN, Infinity])('rejects invalid limits', async (limit) => {
    const { repository, query } = setup();

    await expect(repository.list(filters, null, null, limit)).rejects.toThrow();

    expect(query).not.toHaveBeenCalled();
  });

  it('rejects fabricated auto-close exit timestamps', async () => {
    const { repository } = setup([
      {
        ...student,
        auto_closed: true,
      },
    ]);

    await expect(repository.list(filters, null, null, 10)).rejects.toThrow();
  });

  it('does not expose unrelated personal data', async () => {
    const { repository } = setup([
      {
        ...student,
        email: 'private@example.invalid',
        totp_secret_encrypted: 'private',
      },
    ]);

    const [visit] = await repository.list(filters, null, null, 10);

    expect(visit).not.toHaveProperty('email');
    expect(visit).not.toHaveProperty('totp_secret_encrypted');
  });

  it('propagates database errors', async () => {
    const { repository, query } = setup();

    query.mockRejectedValueOnce(new Error('Database unavailable'));

    await expect(repository.list(filters, null, null, 10)).rejects.toThrow('Database unavailable');
  });
});
