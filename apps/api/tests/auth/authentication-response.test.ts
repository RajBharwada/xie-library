import { describe, expect, it } from 'vitest';

import type { StaffProfile } from '@xie-library/shared';

import { generateToken } from '../../src/auth/crypto/tokens.js';

import {
  publicVerifyCodeResponse,
  publicVerifyTotpResponse,
  publicAuthMeResponse,
  publicLogoutResponse,
} from '../../src/auth/http/authentication-response.js';

const staff: StaffProfile = {
  id: '12345678-1234-4234-8234-123456789abc',
  xieId: 'TEST-FACULTY-001',
  fullName: 'Test Faculty',
  email: 'faculty@xavier.ac.in',
  role: 'faculty',
};

describe('Public authentication responses', () => {
  it('returns only the public faculty authentication response', () => {
    const token = generateToken();

    const response = publicVerifyCodeResponse({
      status: 'authenticated',
      staff,
      sessionToken: token,
      expiresAt: new Date(),
    });

    expect(response).toEqual({
      status: 'authenticated',
      staff,
    });

    expect(JSON.stringify(response)).not.toContain(token);
  });

  it('does not expose pending challenge credentials', () => {
    const token = generateToken();

    const response = publicVerifyCodeResponse({
      status: 'totp_required',
      challengeToken: token,
      expiresAt: new Date(),
    });

    expect(response).toEqual({
      status: 'totp_required',
    });

    expect(JSON.stringify(response)).not.toContain(token);
  });

  it('rejects unsuccessful OTP authentication', () => {
    expect(() =>
      publicVerifyCodeResponse({
        status: 'rejected',
      }),
    ).toThrow('Authentication failed');
  });

  it('returns only the public privileged authentication response', () => {
    const token = generateToken();

    const admin: StaffProfile = {
      ...staff,
      role: 'admin',
    };

    const response = publicVerifyTotpResponse({
      status: 'authenticated',
      staff: admin,
      sessionToken: token,
      expiresAt: new Date(),
    });

    expect(response).toEqual({
      status: 'authenticated',
      staff: admin,
    });

    expect(JSON.stringify(response)).not.toContain(token);
  });

  it('rejects unsuccessful TOTP authentication', () => {
    expect(() =>
      publicVerifyTotpResponse({
        status: 'rejected',
      }),
    ).toThrow('Authentication failed');
  });

  it('returns only the public staff identity', () => {
    expect(publicAuthMeResponse(staff)).toEqual({
      staff,
    });
  });

  it('returns the canonical logout response', () => {
    expect(publicLogoutResponse()).toEqual({
      status: 'logged_out',
    });
  });

  it('rejects unexpected fields in a staff profile', () => {
    const invalidProfile = {
      ...staff,
      sessionIdHash: 'a'.repeat(64),
    };

    expect(() => publicAuthMeResponse(invalidProfile)).toThrow();
  });
});
