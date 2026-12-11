import { describe, expect, it } from 'vitest';

import type { StaffRole } from '@xie-library/shared';

import { EligibilityService } from '../../src/auth/services/eligibility.service.js';

import { loadAuthPolicy } from '../../src/config/auth-policy.js';

import { createMockStaff, createMockStaffRepository } from '../helpers/mock-staff-repository.js';

const EMAIL = 'faculty-test@xavier.ac.in';

describe('EligibilityService', () => {
  const policy = loadAuthPolicy({});

  it('accepts an eligible faculty account', async () => {
    const staff = createMockStaff();

    const repository = createMockStaffRepository(staff);

    const service = new EligibilityService(repository, policy);

    expect(await service.check(EMAIL)).toEqual({
      eligible: true,
      staff,
    });
  });

  it('normalizes email before repository lookup', async () => {
    const repository = createMockStaffRepository(createMockStaff());

    const service = new EligibilityService(repository, policy);

    const result = await service.check(' FACULTY-TEST@XAVIER.AC.IN ');

    expect(result.eligible).toBe(true);

    expect(repository.findByEmail).toHaveBeenCalledExactlyOnceWith(EMAIL);
  });

  it.each(['', 'invalid-email', 'faculty@', '@xavier.ac.in'])(
    'rejects invalid email: %s',
    async (email) => {
      const repository = createMockStaffRepository();

      const service = new EligibilityService(repository, policy);

      expect(await service.check(email)).toEqual({
        eligible: false,
        reason: 'invalid_email',
      });

      expect(repository.findByEmail).not.toHaveBeenCalled();
    },
  );

  it.each([
    'faculty@gmail.com',
    'faculty@fakexavier.ac.in',
    'faculty@xavier.ac.in.example.com',
    'faculty@other.xavier.ac.in',
    'faculty@xavier-ac.in',
  ])('rejects unauthorized domain: %s', async (email) => {
    const repository = createMockStaffRepository();

    const service = new EligibilityService(repository, policy);

    expect(await service.check(email)).toEqual({
      eligible: false,
      reason: 'domain_not_allowed',
    });

    expect(repository.findByEmail).not.toHaveBeenCalled();
  });

  it('rejects an unregistered account', async () => {
    const repository = createMockStaffRepository();

    const service = new EligibilityService(repository, policy);

    expect(await service.check(EMAIL)).toEqual({
      eligible: false,
      reason: 'account_not_found',
    });
  });

  it('rejects an inactive staff account', async () => {
    const repository = createMockStaffRepository(
      createMockStaff({
        isActive: false,
      }),
    );

    const service = new EligibilityService(repository, policy);

    expect(await service.check(EMAIL)).toEqual({
      eligible: false,
      reason: 'account_inactive',
    });
  });

  it('rejects an inactive associated person', async () => {
    const repository = createMockStaffRepository(
      createMockStaff({
        personIsActive: false,
      }),
    );

    const service = new EligibilityService(repository, policy);

    expect(await service.check(EMAIL)).toEqual({
      eligible: false,
      reason: 'person_inactive',
    });
  });

  it('rejects an incorrect repository email', async () => {
    const repository = createMockStaffRepository(
      createMockStaff({
        email: 'different-test@xavier.ac.in',
      }),
    );

    const service = new EligibilityService(repository, policy);

    expect(await service.check(EMAIL)).toEqual({
      eligible: false,
      reason: 'account_email_mismatch',
    });
  });

  it('rejects an invalid stored email', async () => {
    const repository = createMockStaffRepository(
      createMockStaff({
        email: 'invalid-email',
      }),
    );

    const service = new EligibilityService(repository, policy);

    expect(await service.check(EMAIL)).toEqual({
      eligible: false,
      reason: 'account_email_mismatch',
    });
  });

  it.each(['student', 'superadmin', 'kiosk', 'ADMIN'])(
    'rejects an invalid stored role: %s',
    async (role) => {
      const repository = createMockStaffRepository(
        createMockStaff({
          role: role as StaffRole,
        }),
      );

      const service = new EligibilityService(repository, policy);

      expect(await service.check(EMAIL)).toEqual({
        eligible: false,
        reason: 'invalid_role',
      });
    },
  );

  it.each(['faculty', 'librarian'] as const)(
    'rejects %s accounts on the student domain',
    async (role) => {
      const email = 'test@student.xavier.ac.in';

      const repository = createMockStaffRepository(
        createMockStaff({
          email,
          role,
        }),
      );

      const service = new EligibilityService(repository, policy);

      expect(await service.check(email)).toEqual({
        eligible: false,
        reason: 'role_domain_not_allowed',
      });
    },
  );

  it.each(['xavier.ac.in', 'student.xavier.ac.in'])(
    'accepts registered administrators on %s',
    async (domain) => {
      const email = `admin-test@${domain}`;

      const repository = createMockStaffRepository(
        createMockStaff({
          email,
          role: 'admin',
        }),
      );

      const service = new EligibilityService(repository, policy);

      expect((await service.check(email)).eligible).toBe(true);
    },
  );

  it('accepts librarians on the primary domain', async () => {
    const repository = createMockStaffRepository(
      createMockStaff({
        role: 'librarian',
      }),
    );

    const service = new EligibilityService(repository, policy);

    expect((await service.check(EMAIL)).eligible).toBe(true);
  });

  it('rejects unregistered student email accounts', async () => {
    const repository = createMockStaffRepository();

    const service = new EligibilityService(repository, policy);

    expect(await service.check('test@student.xavier.ac.in')).toEqual({
      eligible: false,
      reason: 'account_not_found',
    });
  });

  it('enforces restricted deployment domains', async () => {
    const email = 'admin-test@student.xavier.ac.in';

    const repository = createMockStaffRepository(
      createMockStaff({
        email,
        role: 'admin',
      }),
    );

    const restrictedPolicy = loadAuthPolicy({
      ALLOWED_STAFF_DOMAINS: 'xavier.ac.in',
    });

    const service = new EligibilityService(repository, restrictedPolicy);

    expect(await service.check(email)).toEqual({
      eligible: false,
      reason: 'domain_not_allowed',
    });

    expect(repository.findByEmail).not.toHaveBeenCalled();
  });

  it('propagates repository failures', async () => {
    const repository = createMockStaffRepository();

    repository.findByEmail.mockRejectedValue(new Error('Synthetic database failure'));

    const service = new EligibilityService(repository, policy);

    await expect(service.check(EMAIL)).rejects.toThrow('Synthetic database failure');
  });
});
