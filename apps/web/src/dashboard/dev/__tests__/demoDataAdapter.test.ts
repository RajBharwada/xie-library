import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('demoDataAdapter production isolation', () => {
  it('rejects access to synthetic attendance data in production mode', async () => {
    vi.stubEnv('DEV', false);

    await expect(import('../demoDataAdapter')).rejects.toThrow(
      'Demo attendance data is available only in development.',
    );
  });
});
