import { z } from 'zod';

import { StaffRoleSchema } from './roles.js';

export const EmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const OtpCodeSchema = z.string().regex(/^[0-9]{6}$/);

export const TotpCodeSchema = z.string().regex(/^[0-9]{6}$/);

export const StaffProfileSchema = z.strictObject({
  id: z.uuid(),
  xieId: z.string().min(1),
  fullName: z.string().min(1),
  email: EmailSchema,
  role: StaffRoleSchema,
});

export const RequestCodeRequestSchema = z.strictObject({
  email: EmailSchema,
});

export const RequestCodeResponseSchema = z.strictObject({
  message: z.literal('If the account is eligible, a verification code will be sent.'),
});

export const VerifyCodeRequestSchema = z.strictObject({
  email: EmailSchema,
  code: OtpCodeSchema,
});

export const VerifyCodeResponseSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('authenticated'),
    staff: StaffProfileSchema,
  }),

  z.strictObject({
    status: z.literal('totp_required'),
  }),
]);

export const VerifyTotpRequestSchema = z.strictObject({
  code: TotpCodeSchema,
});

export const VerifyTotpResponseSchema = z.strictObject({
  status: z.literal('authenticated'),
  staff: StaffProfileSchema,
});

export const AuthMeResponseSchema = z.strictObject({
  staff: StaffProfileSchema,
});

export const LogoutResponseSchema = z.strictObject({
  status: z.literal('logged_out'),
});

export type StaffProfile = z.infer<typeof StaffProfileSchema>;

export type RequestCodeRequest = z.infer<typeof RequestCodeRequestSchema>;

export type RequestCodeResponse = z.infer<typeof RequestCodeResponseSchema>;

export type VerifyCodeRequest = z.infer<typeof VerifyCodeRequestSchema>;

export type VerifyCodeResponse = z.infer<typeof VerifyCodeResponseSchema>;

export type VerifyTotpRequest = z.infer<typeof VerifyTotpRequestSchema>;

export type VerifyTotpResponse = z.infer<typeof VerifyTotpResponseSchema>;

export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

export type LogoutResponse = z.infer<typeof LogoutResponseSchema>;
