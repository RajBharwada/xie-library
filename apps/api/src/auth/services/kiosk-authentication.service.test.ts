import { describe, expect, it, vi } from 'vitest';

import { hashToken } from '../crypto/tokens.js';

import type { KioskDeviceRecord, KioskDeviceRepository } from '../repositories/kiosk.repository.js';

import { authenticateKiosk, parseKioskAuthorization } from './kiosk-authentication.service.js';

const token = Buffer.alloc(32, 1).toString('base64url');
const rotatedToken = Buffer.alloc(32, 2).toString('base64url');

const deviceId = '11111111-1111-4111-8111-111111111111';

const now = new Date('2026-12-13T00:00:00.000Z');

function fixture(overrides: Partial<KioskDeviceRecord> = {}) {
  const record: KioskDeviceRecord = {
    id: deviceId,
    name: 'Synthetic kiosk',
    tokenHash: hashToken(token),
    isActive: true,
    lastSeen: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };

  const repository = {
    findById: vi.fn(async () => record),
    findByTokenHash: vi.fn(async () => record),
    touchIfActive: vi.fn(async () => true),
  } satisfies KioskDeviceRepository;

  return { record, repository };
}

describe('kiosk authentication', () => {
  it.each([
    undefined,
    null,
    '',
    'Bearer',
    'Basic invalid',
    'Bearer invalid',
    `Bearer  ${token}`,
    `Bearer ${token} `,
    `Bearer ${token}, Bearer ${token}`,
    `Bearer ${token}\n`,
    ['Bearer ' + token],
  ])('rejects malformed authorization: %j', (value) => {
    expect(parseKioskAuthorization(value)).toBeNull();
  });

  it('accepts canonical bearer credentials', () => {
    expect(parseKioskAuthorization(`Bearer ${token}`)).toBe(token);
  });

  it('accepts case-insensitive authentication scheme', () => {
    expect(parseKioskAuthorization(`bearer ${token}`)).toBe(token);
  });

  it('returns only authenticated device identity', async () => {
    const { repository } = fixture();

    const result = await authenticateKiosk(repository, `Bearer ${token}`, now);

    expect(result).toEqual({
      kind: 'kiosk',
      deviceId,
      deviceName: 'Synthetic kiosk',
    });

    expect(repository.findByTokenHash).toHaveBeenCalledExactlyOnceWith(hashToken(token));

    expect(repository.touchIfActive).toHaveBeenCalledExactlyOnceWith(
      deviceId,
      hashToken(token),
      now,
    );

    expect(repository.findById).not.toHaveBeenCalled();
  });

  it('does not query storage for malformed credentials', async () => {
    const { repository } = fixture();

    expect(await authenticateKiosk(repository, 'Bearer invalid', now)).toBeNull();

    expect(repository.findByTokenHash).not.toHaveBeenCalled();
    expect(repository.touchIfActive).not.toHaveBeenCalled();
  });

  it('rejects inactive devices', async () => {
    const { repository } = fixture({ isActive: false });

    expect(await authenticateKiosk(repository, `Bearer ${token}`, now)).toBeNull();

    expect(repository.touchIfActive).not.toHaveBeenCalled();
  });

  it('rejects mismatched credential hashes', async () => {
    const { repository } = fixture({
      tokenHash: hashToken(rotatedToken),
    });

    expect(await authenticateKiosk(repository, `Bearer ${token}`, now)).toBeNull();

    expect(repository.touchIfActive).not.toHaveBeenCalled();
  });

  it('rejects concurrent revocation or rotation', async () => {
    const { repository } = fixture();

    repository.touchIfActive.mockResolvedValueOnce(false);

    expect(await authenticateKiosk(repository, `Bearer ${token}`, now)).toBeNull();
  });

  it('preserves stable identity after credential rotation', async () => {
    const { repository } = fixture({
      tokenHash: hashToken(rotatedToken),
    });

    expect(await authenticateKiosk(repository, `Bearer ${rotatedToken}`, now)).toEqual({
      kind: 'kiosk',
      deviceId,
      deviceName: 'Synthetic kiosk',
    });
  });

  it('rejects unknown credentials', async () => {
    const repository: KioskDeviceRepository = {
      findById: vi.fn(async () => null),
      findByTokenHash: vi.fn(async () => null),
      touchIfActive: vi.fn(async () => false),
    };

    expect(await authenticateKiosk(repository, `Bearer ${token}`, now)).toBeNull();

    expect(repository.touchIfActive).not.toHaveBeenCalled();
  });

  it('preserves infrastructure failures', async () => {
    const { repository } = fixture();

    repository.findByTokenHash.mockRejectedValueOnce(new Error('Synthetic storage failure'));

    await expect(authenticateKiosk(repository, `Bearer ${token}`, now)).rejects.toThrow(
      'Synthetic storage failure',
    );
  });
});
