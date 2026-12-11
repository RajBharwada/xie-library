import { vi } from 'vitest';

import type { StaffRecord, StaffRepository } from '../../src/auth/repositories/staff.repository.js';

export function createMockStaff(overrides: Partial<StaffRecord> = {}): StaffRecord {
  return {
    id: '550e8400-e29b-41d4-a716-446655440000',
    xieId: 'TEST-001',
    fullName: 'Synthetic Staff Member',
    email: 'faculty-test@xavier.ac.in',
    role: 'faculty',
    isActive: true,
    personIsActive: true,
    totpSecretEncrypted: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),

    ...overrides,
  };
}

export function createMockStaffRepository(record: StaffRecord | null = null) {
  return {
    findById: vi.fn<StaffRepository['findById']>().mockResolvedValue(record),

    findByEmail: vi.fn<StaffRepository['findByEmail']>().mockResolvedValue(record),
  } satisfies StaffRepository;
}
