import {
  PersonProfileSchema,
  PersonSummarySchema,
  type PersonProfile,
  type PersonSummary,
} from '@xie-library/shared';

import type { DatabaseQueryable } from '../../lib/database/query.js';

interface PersonRow {
  xie_id: string;
  person_type: string;
  full_name: string;
  department: string;
  year: number | null;
  division: string | null;
  designation?: string | null;
  is_active: boolean;
}

export interface PeopleRepository {
  search(query: string, after: string | null, limit: number): Promise<PersonSummary[]>;

  findById(xieId: string): Promise<PersonProfile | null>;
}

function mapSummary(row: PersonRow): PersonSummary {
  return PersonSummarySchema.parse({
    xieId: row.xie_id,
    personType: row.person_type,
    fullName: row.full_name,
    department: row.department,
    year: row.year,
    division: row.division,
    isActive: row.is_active,
  });
}

export class PostgresPeopleRepository implements PeopleRepository {
  constructor(private readonly database: DatabaseQueryable) {}

  async search(query: string, after: string | null, limit: number): Promise<PersonSummary[]> {
    if (
      query.length < 2 ||
      query.length > 128 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 101
    ) {
      throw new Error('Invalid people repository search arguments');
    }

    const result = await this.database.query<PersonRow>(
      `
        SELECT
          xie_id,
          person_type,
          full_name,
          department,
          year,
          division,
          is_active
        FROM public.people
        WHERE (
          strpos(lower(xie_id), lower($1::text)) > 0
          OR strpos(lower(full_name), lower($1::text)) > 0
        )
        AND (
          $2::text IS NULL
          OR xie_id COLLATE "C" > $2::text COLLATE "C"
        )
        ORDER BY xie_id COLLATE "C" ASC
        LIMIT $3
      `,
      [query, after, limit],
    );

    return result.rows.map(mapSummary);
  }

  async findById(xieId: string): Promise<PersonProfile | null> {
    const result = await this.database.query<PersonRow>(
      `
        SELECT
          xie_id,
          person_type,
          full_name,
          department,
          year,
          division,
          designation,
          is_active
        FROM public.people
        WHERE xie_id = $1
      `,
      [xieId],
    );

    const row = result.rows[0];

    if (row === undefined) {
      return null;
    }

    return PersonProfileSchema.parse({
      ...mapSummary(row),
      designation: row.designation,
    });
  }
}
