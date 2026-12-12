import { z } from 'zod';

import { UtcTimestampSchema } from '../common/dates.js';
import { UuidSchema } from '../common/identifiers.js';
import { compareUtcTimestamps } from '../common/timestamp-comparison.js';

export const KioskDeviceIdSchema = UuidSchema;

export type KioskDeviceId = z.infer<typeof KioskDeviceIdSchema>;

export const KioskDeviceNameSchema = z
  .string()
  .trim()
  .superRefine((name, ctx) => {
    const length = Array.from(name).length;

    if (length < 1 || length > 128) {
      ctx.addIssue({
        code: 'custom',
        message: 'Device name must contain between 1 and 128 characters',
      });
    }

    if (name.includes('\u0000')) {
      ctx.addIssue({
        code: 'custom',
        message: 'Device name must not contain NUL characters',
      });
    }

    if (/[\uD800-\uDFFF]/u.test(name)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Device name must contain valid Unicode characters',
      });
    }
  });

export type KioskDeviceName = z.infer<typeof KioskDeviceNameSchema>;

export const KioskDeviceTokenSchema = z
  .string()
  .length(43)
  .regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/, {
    message: 'Expected a canonical 32-byte Base64URL device credential',
  });

export type KioskDeviceToken = z.infer<typeof KioskDeviceTokenSchema>;

export const KioskDeviceIdentitySchema = z.strictObject({
  deviceId: KioskDeviceIdSchema,
  deviceName: KioskDeviceNameSchema,
});

export type KioskDeviceIdentity = z.infer<typeof KioskDeviceIdentitySchema>;

export const KioskDeviceMeResponseSchema = z.strictObject({
  device: KioskDeviceIdentitySchema,
});

export type KioskDeviceMeResponse = z.infer<typeof KioskDeviceMeResponseSchema>;

export const KioskDeviceProfileSchema = KioskDeviceIdentitySchema.safeExtend({
  isActive: z.boolean(),
  lastSeen: UtcTimestampSchema.nullable(),
  createdAt: UtcTimestampSchema,
}).superRefine((device, ctx) => {
  if (device.lastSeen !== null && compareUtcTimestamps(device.lastSeen, device.createdAt) === -1) {
    ctx.addIssue({
      code: 'custom',
      path: ['lastSeen'],
      message: 'Device last-seen timestamp must not precede creation',
    });
  }
});

export type KioskDeviceProfile = z.infer<typeof KioskDeviceProfileSchema>;
