import { describe, expect, it } from 'vitest';

import { isDomainAllowedForRole, loadAuthPolicy } from '../../src/config/auth-policy.js';

describe('loadAuthPolicy', () => {
  it('uses the approved default college domains', () => {
    expect(loadAuthPolicy({}).allowedDomains).toEqual(['xavier.ac.in', 'student.xavier.ac.in']);
  });

  it('supports restricting the allowed domains', () => {
    const policy = loadAuthPolicy({
      ALLOWED_STAFF_DOMAINS: 'xavier.ac.in',
    });

    expect(policy.allowedDomains).toEqual(['xavier.ac.in']);
  });

  it('normalizes domain case and whitespace', () => {
    const policy = loadAuthPolicy({
      ALLOWED_STAFF_DOMAINS: ' XAVIER.AC.IN , STUDENT.XAVIER.AC.IN ',
    });

    expect(policy.allowedDomains).toEqual(['xavier.ac.in', 'student.xavier.ac.in']);
  });

  it('removes duplicate domains', () => {
    const policy = loadAuthPolicy({
      ALLOWED_STAFF_DOMAINS: 'xavier.ac.in,xavier.ac.in',
    });

    expect(policy.allowedDomains).toEqual(['xavier.ac.in']);
  });

  it.each([
    '',
    'gmail.com',
    '*.xavier.ac.in',
    'xavier.ac.in.example.com',
    'xavier.ac.in,gmail.com',
    'xavier.ac.in,',
    'https://xavier.ac.in',
  ])('rejects invalid domain configuration: %s', (value) => {
    expect(() =>
      loadAuthPolicy({
        ALLOWED_STAFF_DOMAINS: value,
      }),
    ).toThrow('Invalid authentication policy configuration');
  });

  it('prevents mutation of the allowed domain array', () => {
    const policy = loadAuthPolicy({});

    expect(Object.isFrozen(policy.allowedDomains)).toBe(true);
  });
});

describe('isDomainAllowedForRole', () => {
  const policy = loadAuthPolicy({});

  it('allows faculty on the primary domain', () => {
    expect(isDomainAllowedForRole('xavier.ac.in', 'faculty', policy)).toBe(true);
  });

  it('denies faculty on the student domain', () => {
    expect(isDomainAllowedForRole('student.xavier.ac.in', 'faculty', policy)).toBe(false);
  });

  it('allows librarians on the primary domain', () => {
    expect(isDomainAllowedForRole('xavier.ac.in', 'librarian', policy)).toBe(true);
  });

  it('denies librarians on the student domain', () => {
    expect(isDomainAllowedForRole('student.xavier.ac.in', 'librarian', policy)).toBe(false);
  });

  it('allows administrators on the primary domain', () => {
    expect(isDomainAllowedForRole('xavier.ac.in', 'admin', policy)).toBe(true);
  });

  it('allows administrators on the student domain', () => {
    expect(isDomainAllowedForRole('student.xavier.ac.in', 'admin', policy)).toBe(true);
  });

  it('enforces deployment domain restrictions for administrators', () => {
    const restrictedPolicy = loadAuthPolicy({
      ALLOWED_STAFF_DOMAINS: 'xavier.ac.in',
    });

    expect(isDomainAllowedForRole('student.xavier.ac.in', 'admin', restrictedPolicy)).toBe(false);
  });
});
