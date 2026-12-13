import { describe, expect, it, vi } from 'vitest';

import { SignedCursorCodec } from '../../src/lib/pagination/signed-cursor.js';

const cursorCodec = new SignedCursorCodec('ab'.repeat(32), 'people-search');

import type { PersonSummary } from '@xie-library/shared';

import { PeopleDirectoryService } from '../../src/people/services/people-directory.service.js';

import { encodePeopleCursor, decodePeopleCursor } from '../../src/people/services/people-cursor.js';

function person(xieId: string): PersonSummary {
  return {
    xieId,
    personType: 'student',
    fullName: 'Synthetic Student',
    department: 'Computer Engineering',
    year: 2,
    division: 'A',
    isActive: true,
  };
}

function setup() {
  const repository = {
    search: vi.fn().mockResolvedValue([]),
    findById: vi.fn().mockResolvedValue(null),
  };

  return {
    repository,
    service: new PeopleDirectoryService(repository, cursorCodec),
  };
}

describe('PeopleDirectoryService', () => {
  it('normalizes queries and applies default pagination', async () => {
    const { service, repository } = setup();

    expect(await service.search({ q: ' Student ' })).toEqual({
      people: [],
      nextCursor: null,
    });

    expect(repository.search).toHaveBeenCalledWith('Student', null, 51);
  });

  it('accepts a canonical string page size', async () => {
    const { service, repository } = setup();

    await service.search({
      q: 'Student',
      limit: '10',
    });

    expect(repository.search).toHaveBeenCalledWith('Student', null, 11);
  });

  it('returns a cursor when another page exists', async () => {
    const { service, repository } = setup();

    repository.search.mockResolvedValueOnce([person('001'), person('002'), person('003')]);

    const response = await service.search({
      q: 'Student',
      limit: 2,
    });

    expect(response.people.map((p) => p.xieId)).toEqual(['001', '002']);

    expect(decodePeopleCursor(cursorCodec.decode(response.nextCursor!), 'Student')).toBe('002');
  });

  it('passes the cursor position to the repository', async () => {
    const { service, repository } = setup();

    await service.search({
      q: 'Student',
      limit: 10,
      cursor: cursorCodec.encode(encodePeopleCursor('Student', '002')),
    });

    expect(repository.search).toHaveBeenCalledWith('Student', '002', 11);
  });

  it('returns null cursor for the final page', async () => {
    const { service, repository } = setup();

    repository.search.mockResolvedValueOnce([person('001'), person('002')]);

    expect(
      await service.search({
        q: 'Student',
        limit: 2,
      }),
    ).toEqual({
      people: [person('001'), person('002')],
      nextCursor: null,
    });
  });

  it.each([
    {},
    { q: '' },
    { q: 'a' },
    { q: '  a  ' },
    { q: 'a'.repeat(129) },
    { q: 'Student', limit: 0 },
    { q: 'Student', limit: 101 },
    { q: 'Student', limit: '01' },
    { q: 'Student', extra: true },
  ])('rejects invalid queries before database access', async (input) => {
    const { service, repository } = setup();

    await expect(service.search(input)).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });

    expect(repository.search).not.toHaveBeenCalled();
  });

  it('rejects cursors from different queries', async () => {
    const { service, repository } = setup();

    await expect(
      service.search({
        q: 'Faculty',
        cursor: cursorCodec.encode(encodePeopleCursor('Student', '001')),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(repository.search).not.toHaveBeenCalled();
  });

  it('rejects duplicate response identities', async () => {
    const { service, repository } = setup();

    repository.search.mockResolvedValueOnce([person('001'), person('001')]);

    await expect(service.search({ q: 'Student' })).rejects.toThrow();
  });

  it('rejects repository limit violations', async () => {
    const { service, repository } = setup();

    repository.search.mockResolvedValueOnce([person('001'), person('002'), person('003')]);

    await expect(service.search({ q: 'Student', limit: 1 })).rejects.toThrow(
      'PEOPLE_REPOSITORY_LIMIT_VIOLATION',
    );
  });

  it('returns the requested person profile', async () => {
    const { service, repository } = setup();

    const profile = {
      ...person('000123'),
      designation: null,
    };

    repository.findById.mockResolvedValueOnce(profile);

    expect(await service.getProfile({ xieId: '000123' })).toEqual({ person: profile });

    expect(repository.findById).toHaveBeenCalledWith('000123');
  });

  it('returns 404 for a missing person', async () => {
    const { service } = setup();

    await expect(service.getProfile({ xieId: 'missing' })).rejects.toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
    });
  });

  it('rejects an invalid person identifier', async () => {
    const { service, repository } = setup();

    await expect(service.getProfile({ xieId: '' })).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(repository.findById).not.toHaveBeenCalled();
  });

  it('rejects mismatched response identities', async () => {
    const { service, repository } = setup();

    repository.findById.mockResolvedValueOnce({
      ...person('002'),
      designation: null,
    });

    await expect(service.getProfile({ xieId: '001' })).rejects.toThrow();
  });

  it('propagates database failures', async () => {
    const { service, repository } = setup();

    repository.search.mockRejectedValueOnce(new Error('Database unavailable'));

    await expect(service.search({ q: 'Student' })).rejects.toThrow('Database unavailable');
  });
});

describe('People directory signed pagination', () => {
  it('rejects structurally valid unsigned cursors', async () => {
    const { service, repository } = setup();

    await expect(
      service.search({
        q: 'Student',
        cursor: encodePeopleCursor('Student', '001'),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });

    expect(repository.search).not.toHaveBeenCalled();
  });

  it('rejects cursors signed with a different key', async () => {
    const { service, repository } = setup();

    const otherCodec = new SignedCursorCodec('cd'.repeat(32), 'people-search');

    await expect(
      service.search({
        q: 'Student',
        cursor: otherCodec.encode(encodePeopleCursor('Student', '001')),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(repository.search).not.toHaveBeenCalled();
  });

  it('rejects tampered pagination signatures', async () => {
    const { service, repository } = setup();

    const cursor = cursorCodec.encode(encodePeopleCursor('Student', '001'));

    const [payload, signature] = cursor.split('.');

    const modified = (signature![0] === 'A' ? 'B' : 'A') + signature!.slice(1);

    await expect(
      service.search({
        q: 'Student',
        cursor: `${payload}.${modified}`,
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(repository.search).not.toHaveBeenCalled();
  });

  it('rejects signatures belonging to visit history', async () => {
    const { service, repository } = setup();

    const otherCodec = new SignedCursorCodec('ab'.repeat(32), 'visit-history');

    await expect(
      service.search({
        q: 'Student',
        cursor: otherCodec.encode(encodePeopleCursor('Student', '001')),
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
    });

    expect(repository.search).not.toHaveBeenCalled();
  });
});
