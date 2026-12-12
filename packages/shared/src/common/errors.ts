import { z } from 'zod';

export const ErrorCodeSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/);

export const ErrorMessageSchema = z
  .string()
  .min(1)
  .max(512)
  .refine((value) => value.trim().length > 0);

export const ApiErrorSchema = z.strictObject({
  code: ErrorCodeSchema,
  message: ErrorMessageSchema,
});

export const ApiErrorResponseSchema = z.strictObject({
  error: ApiErrorSchema,
});

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export type ApiError = z.infer<typeof ApiErrorSchema>;

export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
