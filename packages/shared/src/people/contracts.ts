import { z } from 'zod';

import { XieIdSchema } from '../common/identifiers.js';

import { AcademicYearSchema, DepartmentSchema, DivisionSchema } from '../common/domain.js';

import { CursorSchema, PageSizeQuerySchema } from '../common/pagination.js';

import { validatePageLimit } from '../common/pagination-context.js';

const PersonBaseShape = {
  xieId: XieIdSchema,
  fullName: z.string().trim().min(1).max(250),
  department: DepartmentSchema,
  isActive: z.boolean(),
};

export const StudentPersonSchema = z.strictObject({
  ...PersonBaseShape,
  personType: z.literal('student'),
  year: AcademicYearSchema,
  division: DivisionSchema,
});

export const FacultyPersonSchema = z.strictObject({
  ...PersonBaseShape,
  personType: z.literal('faculty'),
  year: z.null(),
  division: z.null(),
});

export const PersonSummarySchema = z.discriminatedUnion('personType', [
  StudentPersonSchema,
  FacultyPersonSchema,
]);

export const PersonProfileSchema = z.discriminatedUnion('personType', [
  StudentPersonSchema.extend({
    designation: z.string().trim().min(1).nullable(),
  }),
  FacultyPersonSchema.extend({
    designation: z.string().trim().min(1).nullable(),
  }),
]);

export const PersonParamsSchema = z.strictObject({
  xieId: XieIdSchema,
});

export const PeopleSearchQuerySchema = z.strictObject({
  q: z.string().trim().min(2).max(128),
  limit: PageSizeQuerySchema,
  cursor: CursorSchema.optional(),
});

export const PeopleSearchResponseSchema = z.strictObject({
  people: z.array(PersonSummarySchema).max(100),
  nextCursor: CursorSchema.nullable(),
});

export const PersonProfileResponseSchema = z.strictObject({
  person: PersonProfileSchema,
});

export type StudentPerson = z.infer<typeof StudentPersonSchema>;

export type FacultyPerson = z.infer<typeof FacultyPersonSchema>;

export type PersonSummary = z.infer<typeof PersonSummarySchema>;

export type PersonProfile = z.infer<typeof PersonProfileSchema>;

export type PersonParams = z.infer<typeof PersonParamsSchema>;

export type PeopleSearchQuery = z.infer<typeof PeopleSearchQuerySchema>;

export type PeopleSearchResponse = z.infer<typeof PeopleSearchResponseSchema>;

export type PersonProfileResponse = z.infer<typeof PersonProfileResponseSchema>;

export const PeopleSearchExchangeSchema = z
  .strictObject({
    query: PeopleSearchQuerySchema,
    response: PeopleSearchResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    validatePageLimit(query.limit, response.people.length, 'people', ctx);

    const seenXieIds = new Set<string>();

    for (const [index, person] of response.people.entries()) {
      if (seenXieIds.has(person.xieId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['response', 'people', index, 'xieId'],
          message: 'Duplicate person identifier',
        });
      }

      seenXieIds.add(person.xieId);
    }
  });

export type PeopleSearchExchange = z.infer<typeof PeopleSearchExchangeSchema>;

export const PersonProfileExchangeSchema = z
  .strictObject({
    params: PersonParamsSchema,
    response: PersonProfileResponseSchema,
  })
  .superRefine(({ params, response }, ctx) => {
    if (response.person.xieId !== params.xieId) {
      ctx.addIssue({
        code: 'custom',
        path: ['response', 'person', 'xieId'],
        message: 'Person profile does not match the requested identifier',
      });
    }
  });

export type PersonProfileExchange = z.infer<typeof PersonProfileExchangeSchema>;
