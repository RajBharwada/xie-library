import { describe, expect, it, vi } from 'vitest';

import type { DatabaseQueryable } from '../../src/lib/database/query.js';

import { PostgresPeopleRepository } from '../../src/people/repositories/postgres-people.repository.js';

const student = {
  xie_id: '000123',
  person_type: 'student',
  full_name: 'Synthetic Student',
  department: 'Computer Engineering',
  year: 2,
  division: 'A',
  designation: null,
  is_active: true,
};

const faculty = {
  xie_id: '000456',
  person_type: 'faculty',
  full_name: 'Synthetic Faculty',
  department: 'Computer Engineering',
  year: null,
  division: null,
  designation: 'Professor',
  is_active: false,
};

function setup(rows: unknown[] = []) {
  const query = vi.fn().mockResolvedValue({
    rows,
    rowCount: rows.length,
  });

  const database = { query } as unknown as DatabaseQueryable;

  return {
    query,
    repository: new PostgresPeopleRepository(database),
  };
}

describe('PostgresPeopleRepository', () => {
  it('preserves identifiers and maps student records', async () => {
    const { repository } = setup([student]);

    expect(await repository.search('Synthetic', null, 10)).toEqual([
      {
        xieId: '000123',
        personType: 'student',
        fullName: 'Synthetic Student',
        department: 'Computer Engineering',
        year: 2,
        division: 'A',
        isActive: true,
      },
    ]);
  });

  it('maps faculty and preserves inactive status', async () => {
    const { repository } = setup([faculty]);

    expect(await repository.search('Faculty', null, 10)).toEqual([
      {
        xieId: '000456',
        personType: 'faculty',
        fullName: 'Synthetic Faculty',
        department: 'Computer Engineering',
        year: null,
        division: null,
        isActive: false,
      },
    ]);
  });

  it('binds search terms as parameters', async () => {
    const { repository, query } = setup();

    const term = "' OR 1=1 --";

    await repository.search(term, null, 20);

    const [sql, parameters] = query.mock.calls[0]!;

    expect(sql).not.toContain(term);
    expect(parameters).toEqual([term, null, 20]);
  });

  it('uses literal substring matching', async () => {
    const { repository, query } = setup();

    await repository.search('%_', null, 10);

    const [sql, parameters] = query.mock.calls[0]!;

    expect(sql).toContain('strpos');
    expect(sql).not.toMatch(/\bILIKE\b/i);
    expect(parameters).toEqual(['%_', null, 10]);
  });

  it('uses consistent keyset ordering', async () => {
    const { repository, query } = setup();

    await repository.search('Synthetic', '000123', 21);

    const [sql, parameters] = query.mock.calls[0]!;

    expect(sql).toContain('xie_id COLLATE "C" >');
    expect(sql).toContain('ORDER BY xie_id COLLATE "C" ASC');
    expect(parameters).toEqual(['Synthetic', '000123', 21]);
  });

  it('supports one extra row for pagination', async () => {
    const { repository, query } = setup();

    await repository.search('Synthetic', null, 101);

    expect(query).toHaveBeenCalledTimes(1);
  });

  it.each([0, -1, 102, 1.5, NaN, Infinity])(
    'rejects invalid repository limit %s',
    async (limit) => {
      const { repository, query } = setup();

      await expect(repository.search('Synthetic', null, limit)).rejects.toThrow();

      expect(query).not.toHaveBeenCalled();
    },
  );

  it.each(['', 'a', 'a'.repeat(129)])('rejects invalid search length', async (term) => {
    const { repository, query } = setup();

    await expect(repository.search(term, null, 10)).rejects.toThrow();

    expect(query).not.toHaveBeenCalled();
  });

  it('returns an empty search result', async () => {
    const { repository } = setup();

    expect(await repository.search('Missing', null, 10)).toEqual([]);
  });

  it('retrieves an individual profile', async () => {
    const { repository, query } = setup([faculty]);

    const result = await repository.findById('000456');

    expect(result).toEqual({
      xieId: '000456',
      personType: 'faculty',
      fullName: 'Synthetic Faculty',
      department: 'Computer Engineering',
      year: null,
      division: null,
      designation: 'Professor',
      isActive: false,
    });

    expect(query.mock.calls[0]![1]).toEqual(['000456']);
  });

  it('returns null for a missing person', async () => {
    const { repository } = setup();

    expect(await repository.findById('missing')).toBeNull();
  });

  it('does not expose sensitive database fields', async () => {
    const { repository, query } = setup([
      {
        ...faculty,
        email: 'synthetic@example.invalid',
        password: 'not-public',
        totp_secret_encrypted: 'not-public',
      },
    ]);

    const result = await repository.findById('000456');

    expect(result).not.toHaveProperty('email');
    expect(result).not.toHaveProperty('password');
    expect(result).not.toHaveProperty('totp_secret_encrypted');

    const [sql] = query.mock.calls[0]!;

    expect(sql).not.toMatch(/\bemail\b/i);
    expect(sql).not.toMatch(/\bSELECT\s+\*/i);
  });

  it('rejects malformed persisted academic data', async () => {
    const { repository } = setup([{ ...student, year: null }]);

    await expect(repository.search('Synthetic', null, 10)).rejects.toThrow();
  });

  it('propagates database failures', async () => {
    const { repository, query } = setup();

    query.mockRejectedValueOnce(new Error('Database unavailable'));

    await expect(repository.search('Synthetic', null, 10)).rejects.toThrow('Database unavailable');
  });
});
