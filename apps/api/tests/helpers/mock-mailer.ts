import { vi } from 'vitest';

import type { Mailer } from '../../src/lib/mail/mailer.js';

export function createMockMailer() {
  return {
    send: vi.fn<Mailer['send']>().mockResolvedValue(undefined),
  } satisfies Mailer;
}
