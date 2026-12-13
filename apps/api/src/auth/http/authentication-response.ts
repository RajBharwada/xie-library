import {
  VerifyCodeResponseSchema,
  VerifyTotpResponseSchema,
  AuthMeResponseSchema,
  LogoutResponseSchema,
} from '@xie-library/shared';

import type {
  StaffProfile,
  VerifyCodeResponse,
  VerifyTotpResponse,
  AuthMeResponse,
  LogoutResponse,
} from '@xie-library/shared';

import type {
  AuthenticationCompletionResult,
  TotpCompletionResult,
} from '../services/authentication-completion.service.js';

import { AppError } from '../../lib/errors.js';

export function rejectAuthentication(): never {
  throw new AppError(401, 'UNAUTHENTICATED', 'Authentication failed');
}

export function publicVerifyCodeResponse(
  result: AuthenticationCompletionResult,
): VerifyCodeResponse {
  switch (result.status) {
    case 'rejected':
      return rejectAuthentication();

    case 'totp_required':
      return VerifyCodeResponseSchema.parse({
        status: 'totp_required',
      });

    case 'authenticated':
      return VerifyCodeResponseSchema.parse({
        status: 'authenticated',
        staff: result.staff,
      });
  }
}

export function publicVerifyTotpResponse(result: TotpCompletionResult): VerifyTotpResponse {
  if (result.status !== 'authenticated') {
    return rejectAuthentication();
  }

  return VerifyTotpResponseSchema.parse({
    status: 'authenticated',
    staff: result.staff,
  });
}

export function publicAuthMeResponse(staff: StaffProfile): AuthMeResponse {
  return AuthMeResponseSchema.parse({
    staff,
  });
}

export function publicLogoutResponse(): LogoutResponse {
  return LogoutResponseSchema.parse({
    status: 'logged_out',
  });
}
