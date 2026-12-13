import {
  PersonParamsSchema,
  PersonVisitsExchangeSchema,
  VisitsExchangeSchema,
  VisitsQuerySchema,
  type VisitsQuery,
  type VisitsResponse,
  type PersonVisitsResponse,
} from '@xie-library/shared';

import { AppError } from '../../lib/errors.js';
import type { SignedCursorCodec } from '../../lib/pagination/signed-cursor.js';

import type { VisitHistoryRepository } from '../repositories/postgres-visit-history.repository.js';

import { decodeVisitHistoryCursor, encodeVisitHistoryCursor } from './visit-history-cursor.js';

export class VisitHistoryService {
  constructor(
    private readonly repository: VisitHistoryRepository,
    private readonly cursorCodec: SignedCursorCodec,
  ) {}

  async list(input: unknown): Promise<VisitsResponse> {
    const query = this.parseQuery(input);

    const response = await this.readPage(query, null);

    return VisitsExchangeSchema.parse({
      query,
      response,
    }).response;
  }

  async listForPerson(paramsInput: unknown, queryInput: unknown): Promise<PersonVisitsResponse> {
    const params = PersonParamsSchema.safeParse(paramsInput);

    if (!params.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid person identifier');
    }

    const query = this.parseQuery(queryInput);

    const response = await this.readPage(query, params.data.xieId);

    return PersonVisitsExchangeSchema.parse({
      params: params.data,
      query,
      response,
    }).response;
  }

  private parseQuery(input: unknown): VisitsQuery {
    const parsed = VisitsQuerySchema.safeParse(input);

    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid visit history query');
    }

    return parsed.data;
  }

  private async readPage(query: VisitsQuery, xieId: string | null): Promise<VisitsResponse> {
    const after =
      query.cursor === undefined
        ? null
        : decodeVisitHistoryCursor(this.cursorCodec.decode(query.cursor), query, xieId);

    const rows = await this.repository.list(query, xieId, after, query.limit + 1);

    if (rows.length > query.limit + 1) {
      throw new Error('VISIT_HISTORY_REPOSITORY_LIMIT_VIOLATION');
    }

    const visits = rows.slice(0, query.limit);

    const last = visits.at(-1);

    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? this.cursorCodec.encode(
            encodeVisitHistoryCursor(query, xieId, {
              entryAt: last.entryAt,
              id: last.id,
            }),
          )
        : null;

    return {
      visits,
      nextCursor,
    };
  }
}
