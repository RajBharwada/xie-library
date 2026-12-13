import { z } from 'zod';

function isApplicationDatabaseUrl(value: string): boolean {
  try {
    const url = new URL(value);

    if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
      return false;
    }

    if (decodeURIComponent(url.username) !== 'library_app') {
      return false;
    }

    if (decodeURIComponent(url.password).length === 0) {
      return false;
    }

    if (url.hostname.length === 0) {
      return false;
    }

    if (url.pathname !== '/xie_library') {
      return false;
    }

    if (url.port !== '') {
      const port = Number(url.port);

      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return false;
      }
    }

    if (url.search !== '' || url.hash !== '') {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

export const DatabaseEnvSchema = z
  .object({
    DATABASE_URL: z
      .string()
      .min(1)
      .refine(isApplicationDatabaseUrl, 'Invalid application database URL'),

    DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),

    DB_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(30000),

    DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(5000),

    DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),

    DB_LOCK_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(5000),

    DB_IDLE_TRANSACTION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(10000),

    DB_APPLICATION_NAME: z
      .string()
      .min(1)
      .max(63)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .default('xie-library-api'),
  })
  .superRefine((env, context) => {
    if (env.DB_LOCK_TIMEOUT_MS >= env.DB_STATEMENT_TIMEOUT_MS) {
      context.addIssue({
        code: 'custom',
        path: ['DB_LOCK_TIMEOUT_MS'],
        message: 'Lock timeout must be shorter than statement timeout',
      });
    }
  });

export type DatabaseEnv = z.infer<typeof DatabaseEnvSchema>;

export function loadDatabaseEnv(source: NodeJS.ProcessEnv = process.env): DatabaseEnv {
  const result = DatabaseEnvSchema.safeParse(source);

  if (!result.success) {
    const invalidFields = [
      ...new Set(result.error.issues.map((issue) => issue.path.join('.'))),
    ].join(', ');

    throw new Error(`Invalid database configuration: ${invalidFields}`);
  }

  return result.data;
}
