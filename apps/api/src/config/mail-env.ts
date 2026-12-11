import { z } from 'zod';

const MailEnvSchema = z.object({
  SMTP_HOST: z.string().trim().min(1).max(253),

  SMTP_PORT: z.coerce
    .number()
    .int()
    .refine((port) => port === 465 || port === 587)
    .default(587),

  SMTP_USER: z.string().trim().min(1).max(320),

  SMTP_PASS: z.string().min(1),

  MAIL_FROM: z.email().trim().toLowerCase(),
});

export interface MailConfig {
  readonly host: string;
  readonly port: number;
  readonly secure: boolean;
  readonly requireTLS: boolean;
  readonly user: string;
  readonly password: string;
  readonly from: string;
}

export function loadMailConfig(source: NodeJS.ProcessEnv = process.env): MailConfig {
  const result = MailEnvSchema.safeParse(source);

  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];

    throw new Error(`Invalid SMTP configuration: ${fields.join(', ')}`);
  }

  const env = result.data;

  return Object.freeze({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    requireTLS: env.SMTP_PORT === 587,
    user: env.SMTP_USER,
    password: env.SMTP_PASS,
    from: env.MAIL_FROM,
  });
}
