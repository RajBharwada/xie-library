import { z } from 'zod';

const SecretSchema = z
  .string()
  .regex(/^[a-fA-F0-9]{64}$/)
  .transform((value) => value.toLowerCase());

export const SecurityEnvSchema = z
  .object({
    SESSION_SECRET: SecretSchema,
    OTP_HMAC_SECRET: SecretSchema,
    TOTP_ENC_KEY: SecretSchema,
  })
  .superRefine((env, context) => {
    const secrets = [env.SESSION_SECRET, env.OTP_HMAC_SECRET, env.TOTP_ENC_KEY];

    if (new Set(secrets).size !== secrets.length) {
      context.addIssue({
        code: 'custom',
        message: 'Security secrets must be independent',
      });
    }
  });

export type SecurityEnv = z.infer<typeof SecurityEnvSchema>;

export function loadSecurityEnv(source: NodeJS.ProcessEnv = process.env): SecurityEnv {
  const result = SecurityEnvSchema.safeParse(source);

  if (!result.success) {
    const invalidFields = result.error.issues
      .map((issue) =>
        issue.path.length > 0 ? issue.path.join('.') : 'security secret configuration',
      )
      .join(', ');

    throw new Error(`Invalid security environment configuration: ${invalidFields}`);
  }

  return result.data;
}
