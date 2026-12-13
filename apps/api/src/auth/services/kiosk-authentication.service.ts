import { KioskDeviceIdentitySchema, KioskDeviceTokenSchema } from '@xie-library/shared';

import { hashToken, verifyToken } from '../crypto/tokens.js';

import type { KioskDeviceRepository } from '../repositories/kiosk.repository.js';
import type { KioskAuthContext } from '../types/context.js';

export function parseKioskAuthorization(authorization: unknown): string | null {
  if (typeof authorization !== 'string') {
    return null;
  }

  const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization);

  if (!match) {
    return null;
  }

  const parsed = KioskDeviceTokenSchema.safeParse(match[1]);

  return parsed.success ? parsed.data : null;
}

export async function authenticateKiosk(
  repository: KioskDeviceRepository,
  authorization: unknown,
  now: Date = new Date(),
): Promise<KioskAuthContext | null> {
  const token = parseKioskAuthorization(authorization);

  if (token === null) {
    return null;
  }

  if (!Number.isFinite(now.getTime())) {
    throw new TypeError('Invalid authentication timestamp');
  }

  const tokenHash = hashToken(token);

  const device = await repository.findByTokenHash(tokenHash);

  if (device === null || !device.isActive || !verifyToken(token, device.tokenHash)) {
    return null;
  }

  const identity = KioskDeviceIdentitySchema.parse({
    deviceId: device.id,
    deviceName: device.name,
  });

  const active = await repository.touchIfActive(device.id, tokenHash, now);

  if (!active) {
    return null;
  }

  return {
    kind: 'kiosk',
    deviceId: identity.deviceId,
    deviceName: identity.deviceName,
  };
}
