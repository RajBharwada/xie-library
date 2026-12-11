import type { StaffRole } from '@xie-library/shared';

export interface StaffRecord {
  id: string;
  xieId: string;
  fullName: string;
  email: string;
  role: StaffRole;
  isActive: boolean;
  personIsActive: boolean;
  totpSecretEncrypted: string | null;
  createdAt: Date;
}

export interface StaffRepository {
  findById(id: string): Promise<StaffRecord | null>;

  findByEmail(email: string): Promise<StaffRecord | null>;
}
