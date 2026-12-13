import {
  PeopleSearchQuerySchema,
  PeopleSearchExchangeSchema,
  PersonParamsSchema,
  PersonProfileExchangeSchema,
  type PeopleSearchResponse,
  type PersonProfileResponse,
} from '@xie-library/shared';

import { AppError } from '../../lib/errors.js';
import type { SignedCursorCodec } from '../../lib/pagination/signed-cursor.js';

import type { PeopleRepository } from '../repositories/postgres-people.repository.js';

import { decodePeopleCursor, encodePeopleCursor } from './people-cursor.js';

export class PeopleDirectoryService {
  constructor(
    private readonly repository: PeopleRepository,
    private readonly cursorCodec: SignedCursorCodec,
  ) {}

  async search(input: unknown): Promise<PeopleSearchResponse> {
    const parsed = PeopleSearchQuerySchema.safeParse(input);

    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid search query');
    }

    const query = parsed.data;

    const after =
      query.cursor === undefined
        ? null
        : decodePeopleCursor(this.cursorCodec.decode(query.cursor), query.q);

    const rows = await this.repository.search(query.q, after, query.limit + 1);

    if (rows.length > query.limit + 1) {
      throw new Error('PEOPLE_REPOSITORY_LIMIT_VIOLATION');
    }

    const people = rows.slice(0, query.limit);

    const last = people.at(-1);

    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? this.cursorCodec.encode(encodePeopleCursor(query.q, last.xieId))
        : null;

    return PeopleSearchExchangeSchema.parse({
      query,
      response: {
        people,
        nextCursor,
      },
    }).response;
  }

  async getProfile(input: unknown): Promise<PersonProfileResponse> {
    const parsed = PersonParamsSchema.safeParse(input);

    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid person identifier');
    }

    const person = await this.repository.findById(parsed.data.xieId);

    if (person === null) {
      throw new AppError(404, 'NOT_FOUND', 'Person not found');
    }

    return PersonProfileExchangeSchema.parse({
      params: parsed.data,
      response: { person },
    }).response;
  }
}
