import { z } from 'zod';

export const STAFF_ROLES = ['faculty', 'librarian', 'admin'] as const;

export const StaffRoleSchema = z.enum(STAFF_ROLES);

export type StaffRole = z.infer<typeof StaffRoleSchema>;

export const TOTP_REQUIRED_ROLES: readonly StaffRole[] = ['librarian', 'admin'];

export function requiresTotp(role: StaffRole): boolean {
  return TOTP_REQUIRED_ROLES.includes(role);
}
