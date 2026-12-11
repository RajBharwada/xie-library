import { z } from 'zod';

import type { StaffRole } from '@xie-library/shared';

export const COLLEGE_DOMAINS = ['xavier.ac.in', 'student.xavier.ac.in'] as const;

export const CollegeDomainSchema = z.enum(COLLEGE_DOMAINS);

export type CollegeDomain = z.infer<typeof CollegeDomainSchema>;

const ROLE_DOMAINS: Readonly<Record<StaffRole, readonly CollegeDomain[]>> = {
  faculty: ['xavier.ac.in'],

  librarian: ['xavier.ac.in'],

  admin: ['xavier.ac.in', 'student.xavier.ac.in'],
};

export interface AuthPolicy {
  readonly allowedDomains: readonly CollegeDomain[];
}

const AuthPolicyEnvSchema = z.object({
  ALLOWED_STAFF_DOMAINS: z
    .string()
    .default(COLLEGE_DOMAINS.join(','))
    .transform((value) => value.split(',').map((domain) => domain.trim().toLowerCase()))
    .pipe(z.array(CollegeDomainSchema).min(1))
    .transform((domains) => [...new Set(domains)]),
});

export function loadAuthPolicy(source: NodeJS.ProcessEnv = process.env): AuthPolicy {
  const result = AuthPolicyEnvSchema.safeParse(source);

  if (!result.success) {
    throw new Error('Invalid authentication policy configuration: ALLOWED_STAFF_DOMAINS');
  }

  return {
    allowedDomains: Object.freeze(result.data.ALLOWED_STAFF_DOMAINS),
  };
}

export function isDomainAllowedForRole(
  domain: CollegeDomain,
  role: StaffRole,
  policy: AuthPolicy,
): boolean {
  return policy.allowedDomains.includes(domain) && ROLE_DOMAINS[role].includes(domain);
}
