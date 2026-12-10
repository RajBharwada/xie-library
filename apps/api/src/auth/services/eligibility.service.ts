import { EmailSchema, StaffRoleSchema } from '@xie-library/shared';

import { CollegeDomainSchema, isDomainAllowedForRole } from '../../config/auth-policy.js';

import type { AuthPolicy } from '../../config/auth-policy.js';

import type { StaffRecord, StaffRepository } from '../repositories/staff.repository.js';

export type EligibilityFailureReason =
  | 'invalid_email'
  | 'domain_not_allowed'
  | 'account_not_found'
  | 'account_inactive'
  | 'person_inactive'
  | 'invalid_role'
  | 'account_email_mismatch'
  | 'role_domain_not_allowed';

export type EligibilityResult =
  | {
      eligible: true;
      staff: StaffRecord;
    }
  | {
      eligible: false;
      reason: EligibilityFailureReason;
    };

export class EligibilityService {
  constructor(
    private readonly staffRepository: StaffRepository,
    private readonly policy: AuthPolicy,
  ) {}

  async check(email: string): Promise<EligibilityResult> {
    const parsedEmail = EmailSchema.safeParse(email);

    if (!parsedEmail.success) {
      return {
        eligible: false,
        reason: 'invalid_email',
      };
    }

    const normalizedEmail = parsedEmail.data;

    const domain = normalizedEmail.slice(normalizedEmail.lastIndexOf('@') + 1);

    const parsedDomain = CollegeDomainSchema.safeParse(domain);

    if (!parsedDomain.success || !this.policy.allowedDomains.includes(parsedDomain.data)) {
      return {
        eligible: false,
        reason: 'domain_not_allowed',
      };
    }

    const staff = await this.staffRepository.findByEmail(normalizedEmail);

    if (!staff) {
      return {
        eligible: false,
        reason: 'account_not_found',
      };
    }

    const storedEmail = EmailSchema.safeParse(staff.email);

    if (!storedEmail.success || storedEmail.data !== normalizedEmail) {
      return {
        eligible: false,
        reason: 'account_email_mismatch',
      };
    }

    if (staff.isActive !== true) {
      return {
        eligible: false,
        reason: 'account_inactive',
      };
    }

    if (staff.personIsActive !== true) {
      return {
        eligible: false,
        reason: 'person_inactive',
      };
    }

    const parsedRole = StaffRoleSchema.safeParse(staff.role);

    if (!parsedRole.success) {
      return {
        eligible: false,
        reason: 'invalid_role',
      };
    }

    if (!isDomainAllowedForRole(parsedDomain.data, parsedRole.data, this.policy)) {
      return {
        eligible: false,
        reason: 'role_domain_not_allowed',
      };
    }

    return {
      eligible: true,
      staff,
    };
  }
}
