import { describe, expect, it } from 'vitest';

import { STAFF_ROLES, StaffRoleSchema, requiresTotp } from '../../src/auth/roles.js';

describe('StaffRoleSchema', () => {
  it.each(STAFF_ROLES)('accepts the %s role', (role) => {
    expect(StaffRoleSchema.safeParse(role).success).toBe(true);
  });

  it.each(['student', 'kiosk', 'superadmin', 'ADMIN', '', null, undefined])(
    'rejects invalid role %s',
    (role) => {
      expect(StaffRoleSchema.safeParse(role).success).toBe(false);
    },
  );
});

describe('requiresTotp', () => {
  it('does not require TOTP for faculty', () => {
    expect(requiresTotp('faculty')).toBe(false);
  });

  it('requires TOTP for librarians', () => {
    expect(requiresTotp('librarian')).toBe(true);
  });

  it('requires TOTP for administrators', () => {
    expect(requiresTotp('admin')).toBe(true);
  });
});
