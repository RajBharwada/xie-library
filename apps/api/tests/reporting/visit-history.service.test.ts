import { describe, expect, it, vi } from 'vitest';

import { SignedCursorCodec } from '../../src/lib/pagination/signed-cursor.js';

const cursorCodec = new SignedCursorCodec('ab'.repeat(32), 'visit-history');

import { VisitRecordSchema, VisitsQuerySchema, type VisitRecord } from '@xie-library/shared';

import { VisitHistoryService } from '../../src/reporting/services/visit-history.service.js';

import { decodeVisitHistoryCursor } from '../../src/reporting/services/visit-history-cursor.js';

const query = VisitsQuerySchema.parse({
  from: '2026-12-01',
  to: '2026-12-13',
  limit: 2,
});

function visit(id: string, overrides: Partial<VisitRecord> = {}): VisitRecord {
  return VisitRecordSchema.parse({
    id,
    xieId: 'TEST-PERSON-001',
    fullName: 'Synthetic Test Person',
    department: 'Computer Engineering',
    entryAt: '2026-12-10T05:00:00.123456Z',
    exitAt: null,
    source: 'scan',
    mode: 'entry_only',
    autoClosed: false,
    personType: 'student',
    year: 1,
    division: 'A',
    ...overrides,
  });
}

function setup(rows: VisitRecord[] = []) {
  const repository = {
    list: vi.fn().mockResolvedValue(rows),
  };

  return {
    repository,
    service: new VisitHistoryService(repository, cursorCodec),
  };
}

describe('VisitHistoryService', () => {
  it('returns an empty page without a cursor', async () => {
    const { service, repository } = setup();

    await expect(service.list(query)).resolves.toEqual({
      visits: [],
      nextCursor: null,
    });

    expect(repository.list).toHaveBeenCalledWith(query, null, null, 3);
  });

  it('returns a complete page without a cursor', async () => {
    const rows = [visit('2'), visit('1')];

    const { service } = setup(rows);

    await expect(service.list(query)).resolves.toEqual({
      visits: rows,
      nextCursor: null,
    });
  });

  it('uses the last returned row for the next cursor', async () => {
    const rows = [visit('3'), visit('2'), visit('1')];

    const { service } = setup(rows);

    const result = await service.list(query);

    expect(result.visits).toEqual(rows.slice(0, 2));

    expect(result.nextCursor).not.toBeNull();

    expect(decodeVisitHistoryCursor(cursorCodec.decode(result.nextCursor!), query, null)).toEqual({
      entryAt: rows[1]!.entryAt,
      id: '2',
    });
  });

  it('passes the decoded position into the repository', async () => {
    const { service, repository } = setup([visit('3'), visit('2'), visit('1')]);

    const first = await service.list(query);

    repository.list.mockResolvedValueOnce([visit('1')]);

    const nextQuery = {
      ...query,
      cursor: first.nextCursor!,
    };

    await expect(service.list(nextQuery)).resolves.toEqual({
      visits: [visit('1')],
      nextCursor: null,
    });

    expect(repository.list).toHaveBeenLastCalledWith(
      nextQuery,
      null,
      {
        entryAt: '2026-12-10T05:00:00.123456Z',
        id: '2',
      },
      3,
    );
  });

  it('rejects invalid queries before database access', async () => {
    const { service, repository } = setup();

    await expect(
      service.list({
        ...query,
        limit: 101,
      }),
    ).rejects.toThrow('Invalid visit history query');

    expect(repository.list).not.toHaveBeenCalled();
  });

  it('rejects malformed cursors before database access', async () => {
    const { service, repository } = setup();

    await expect(
      service.list({
        ...query,
        cursor: 'invalid-cursor',
      }),
    ).rejects.toThrow('Invalid pagination cursor');

    expect(repository.list).not.toHaveBeenCalled();
  });

  it('scopes person history to the requested identifier', async () => {
    const row = visit('1');

    const { service, repository } = setup([row]);

    await expect(service.listForPerson({ xieId: row.xieId }, query)).resolves.toEqual({
      visits: [row],
      nextCursor: null,
    });

    expect(repository.list).toHaveBeenCalledWith(query, row.xieId, null, 3);
  });

  it('rejects person history containing another person', async () => {
    const { service } = setup([
      visit('1', {
        xieId: 'TEST-PERSON-002',
      }),
    ]);

    await expect(service.listForPerson({ xieId: 'TEST-PERSON-001' }, query)).rejects.toThrow();
  });

  it('rejects a global cursor in person history', async () => {
    const { service, repository } = setup([visit('3'), visit('2'), visit('1')]);

    const first = await service.list(query);

    repository.list.mockClear();

    await expect(
      service.listForPerson(
        { xieId: 'TEST-PERSON-001' },
        {
          ...query,
          cursor: first.nextCursor!,
        },
      ),
    ).rejects.toThrow('Invalid pagination cursor');

    expect(repository.list).not.toHaveBeenCalled();
  });

  it('rejects records outside the reporting date range', async () => {
    const { service } = setup([
      visit('1', {
        entryAt: '2026-11-30T05:00:00Z',
      }),
    ]);

    await expect(service.list(query)).rejects.toThrow();
  });

  it('rejects records that violate requested filters', async () => {
    const { service } = setup([visit('1')]);

    await expect(
      service.list({
        ...query,
        department: 'Physics',
      }),
    ).rejects.toThrow();
  });

  it('rejects duplicate visit identifiers', async () => {
    const { service } = setup([visit('1'), visit('1')]);

    await expect(service.list(query)).rejects.toThrow();
  });

  it('rejects repository page-size violations', async () => {
    const { service } = setup([visit('4'), visit('3'), visit('2'), visit('1')]);

    await expect(service.list(query)).rejects.toThrow('VISIT_HISTORY_REPOSITORY_LIMIT_VIOLATION');
  });

  it('propagates database failures', async () => {
    const { service, repository } = setup();

    repository.list.mockRejectedValueOnce(new Error('DATABASE_FAILURE'));

    await expect(service.list(query)).rejects.toThrow('DATABASE_FAILURE');
  });
});

describe('Visit history signed pagination', () => {
  it('rejects an unsigned version of an issued cursor', async () => {
    const { service, repository } = setup([visit('3'), visit('2'), visit('1')]);

    const page = await service.list(query);

    repository.list.mockClear();

    await expect(
      service.list({
        ...query,
        cursor: cursorCodec.decode(page.nextCursor!),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(repository.list).not.toHaveBeenCalled();
  });

  it('rejects cursors after a reporting filter changes', async () => {
    const { service, repository } = setup([visit('3'), visit('2'), visit('1')]);

    const page = await service.list(query);

    repository.list.mockClear();

    await expect(
      service.list({
        ...query,
        department: 'Physics',
        cursor: page.nextCursor!,
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(repository.list).not.toHaveBeenCalled();
  });

  it('rejects cursors signed for another purpose', async () => {
    const { service, repository } = setup([visit('3'), visit('2'), visit('1')]);

    const page = await service.list(query);

    const otherCodec = new SignedCursorCodec('ab'.repeat(32), 'people-search');

    repository.list.mockClear();

    await expect(
      service.list({
        ...query,
        cursor: otherCodec.encode(cursorCodec.decode(page.nextCursor!)),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(repository.list).not.toHaveBeenCalled();
  });

  it('allows page-size changes without changing reporting scope', async () => {
    const { service, repository } = setup([visit('3'), visit('2'), visit('1')]);

    const page = await service.list(query);

    repository.list.mockResolvedValueOnce([visit('1')]);

    await expect(
      service.list({
        ...query,
        limit: 10,
        cursor: page.nextCursor!,
      }),
    ).resolves.toEqual({
      visits: [visit('1')],
      nextCursor: null,
    });
  });
});
