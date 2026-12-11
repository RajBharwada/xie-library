import { describe, expect, it } from 'vitest';

import {
  EmailSchema,
  OtpCodeSchema,
  TotpCodeSchema,
  StaffProfileSchema,
  RequestCodeRequestSchema,
  RequestCodeResponseSchema,
  VerifyCodeRequestSchema,
  VerifyCodeResponseSchema,
  VerifyTotpRequestSchema,
  VerifyTotpResponseSchema,
  AuthMeResponseSchema,
  LogoutResponseSchema,
} from '../../src/auth/contracts.js';

const staff = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  xieId: 'TEST001',
  fullName: 'Test Faculty',
  email: 'faculty@example.com',
  role: 'faculty',
};

describe('EmailSchema', () => {
  it('accepts a valid email', () => {
    expect(EmailSchema.safeParse('faculty@example.com').success).toBe(true);
  });

  it('normalizes email addresses', () => {
    expect(EmailSchema.parse(' FACULTY@EXAMPLE.COM ')).toBe('faculty@example.com');
  });

  it.each(['', 'invalid-email', 'faculty@', '@example.com'])(
    'rejects invalid email %s',
    (email) => {
      expect(EmailSchema.safeParse(email).success).toBe(false);
    },
  );
});

describe('OtpCodeSchema', () => {
  it.each(['123456', '000001', '000000', '999999'])('accepts valid code %s', (code) => {
    expect(OtpCodeSchema.safeParse(code).success).toBe(true);
  });

  it.each(['', '12345', '1234567', 'abcdef', '12345a', ' 123456', 123456, null])(
    'rejects invalid code %s',
    (code) => {
      expect(OtpCodeSchema.safeParse(code).success).toBe(false);
    },
  );
});

describe('TotpCodeSchema', () => {
  it('accepts six digits', () => {
    expect(TotpCodeSchema.safeParse('012345').success).toBe(true);
  });

  it('rejects non-numeric codes', () => {
    expect(TotpCodeSchema.safeParse('abcdef').success).toBe(false);
  });
});

describe('StaffProfileSchema', () => {
  it('accepts a valid staff profile', () => {
    expect(StaffProfileSchema.safeParse(staff).success).toBe(true);
  });

  it('rejects student roles', () => {
    expect(
      StaffProfileSchema.safeParse({
        ...staff,
        role: 'student',
      }).success,
    ).toBe(false);
  });

  it('rejects invalid staff UUIDs', () => {
    expect(
      StaffProfileSchema.safeParse({
        ...staff,
        id: 'invalid',
      }).success,
    ).toBe(false);
  });

  it('rejects unexpected sensitive properties', () => {
    expect(
      StaffProfileSchema.safeParse({
        ...staff,
        password: 'test-password',
      }).success,
    ).toBe(false);
  });
});

describe('RequestCodeRequestSchema', () => {
  it('accepts a valid request', () => {
    expect(
      RequestCodeRequestSchema.safeParse({
        email: staff.email,
      }).success,
    ).toBe(true);
  });

  it('rejects missing email', () => {
    expect(RequestCodeRequestSchema.safeParse({}).success).toBe(false);
  });

  it('rejects unexpected role assignment', () => {
    expect(
      RequestCodeRequestSchema.safeParse({
        email: staff.email,
        role: 'admin',
      }).success,
    ).toBe(false);
  });
});

describe('RequestCodeResponseSchema', () => {
  it('accepts the generic response', () => {
    expect(
      RequestCodeResponseSchema.safeParse({
        message: 'If the account is eligible, a verification code will be sent.',
      }).success,
    ).toBe(true);
  });

  it('rejects account-specific messages', () => {
    expect(
      RequestCodeResponseSchema.safeParse({
        message: 'Account does not exist.',
      }).success,
    ).toBe(false);
  });
});

describe('VerifyCodeRequestSchema', () => {
  it('accepts a valid verification request', () => {
    expect(
      VerifyCodeRequestSchema.safeParse({
        email: staff.email,
        code: '123456',
      }).success,
    ).toBe(true);
  });

  it('rejects invalid codes', () => {
    expect(
      VerifyCodeRequestSchema.safeParse({
        email: staff.email,
        code: '123',
      }).success,
    ).toBe(false);
  });
});

describe('VerifyCodeResponseSchema', () => {
  it('accepts authenticated responses', () => {
    expect(
      VerifyCodeResponseSchema.safeParse({
        status: 'authenticated',
        staff,
      }).success,
    ).toBe(true);
  });

  it('accepts pending TOTP responses', () => {
    expect(
      VerifyCodeResponseSchema.safeParse({
        status: 'totp_required',
      }).success,
    ).toBe(true);
  });

  it('rejects unknown authentication states', () => {
    expect(
      VerifyCodeResponseSchema.safeParse({
        status: 'unknown',
      }).success,
    ).toBe(false);
  });

  it('rejects authenticated responses without staff', () => {
    expect(
      VerifyCodeResponseSchema.safeParse({
        status: 'authenticated',
      }).success,
    ).toBe(false);
  });

  it('rejects staff profiles in pending TOTP responses', () => {
    expect(
      VerifyCodeResponseSchema.safeParse({
        status: 'totp_required',
        staff,
      }).success,
    ).toBe(false);
  });
});

describe('VerifyTotpRequestSchema', () => {
  it('accepts valid TOTP requests', () => {
    expect(
      VerifyTotpRequestSchema.safeParse({
        code: '123456',
      }).success,
    ).toBe(true);
  });

  it('rejects invalid TOTP requests', () => {
    expect(
      VerifyTotpRequestSchema.safeParse({
        code: '123',
      }).success,
    ).toBe(false);
  });
});

describe('VerifyTotpResponseSchema', () => {
  it('accepts authenticated responses', () => {
    expect(
      VerifyTotpResponseSchema.safeParse({
        status: 'authenticated',
        staff,
      }).success,
    ).toBe(true);
  });

  it('rejects responses without a staff profile', () => {
    expect(
      VerifyTotpResponseSchema.safeParse({
        status: 'authenticated',
      }).success,
    ).toBe(false);
  });
});

describe('AuthMeResponseSchema', () => {
  it('accepts authenticated staff profiles', () => {
    expect(AuthMeResponseSchema.safeParse({ staff }).success).toBe(true);
  });

  it('rejects exposed session tokens', () => {
    expect(
      AuthMeResponseSchema.safeParse({
        staff,
        token: 'test-token',
      }).success,
    ).toBe(false);
  });
});

describe('LogoutResponseSchema', () => {
  it('accepts successful logout', () => {
    expect(
      LogoutResponseSchema.safeParse({
        status: 'logged_out',
      }).success,
    ).toBe(true);
  });

  it('rejects unknown logout states', () => {
    expect(
      LogoutResponseSchema.safeParse({
        status: 'unknown',
      }).success,
    ).toBe(false);
  });
});
