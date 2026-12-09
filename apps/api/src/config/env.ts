import { z } from 'zod';

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  API_HOST: z.string().min(1).default('127.0.0.1'),

  API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  APP_ORIGIN: z.url().default('http://localhost:8080'),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  TZ: z.literal('Asia/Kolkata').default('Asia/Kolkata'),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = EnvSchema.safeParse(source);

  if (!result.success) {
    const invalidFields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');

    throw new Error(`Invalid environment configuration: ${invalidFields}`);
  }

  return result.data;
}
