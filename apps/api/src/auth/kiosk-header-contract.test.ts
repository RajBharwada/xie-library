import { describe, expect, it } from 'vitest';

import { AUTH_CONFIG } from './constants.js';

describe('Kiosk authentication header contract', () => {
  it('uses the canonical Authorization header', () => {
    expect(AUTH_CONFIG.KIOSK.TOKEN_HEADER).toBe('authorization');
  });

  it('does not advertise the historical kiosk token header', () => {
    expect(AUTH_CONFIG.KIOSK.TOKEN_HEADER).not.toBe('x-kiosk-token');
  });
});
