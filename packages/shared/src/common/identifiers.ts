import { z } from 'zod';

export const UuidSchema = z.uuid();

export const RequestIdSchema = z.uuid({ version: 'v4' });

export const XieIdSchema = z.string().trim().min(1).max(128);

export const PersonIdentifierSchema = z.string().trim().min(1).max(128);

export const VisitIdSchema = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => value.length < 19 || value <= '9223372036854775807', {
    message: 'Visit identifier exceeds supported range',
  });

export type Uuid = z.infer<typeof UuidSchema>;

export type RequestId = z.infer<typeof RequestIdSchema>;

export type XieId = z.infer<typeof XieIdSchema>;

export type PersonIdentifier = z.infer<typeof PersonIdentifierSchema>;

export type VisitId = z.infer<typeof VisitIdSchema>;
