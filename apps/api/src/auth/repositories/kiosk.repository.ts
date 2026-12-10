export interface KioskDeviceRecord {
  id: string;
  name: string;
  tokenHash: string;
  isActive: boolean;
  lastSeen: Date | null;
  createdAt: Date;
}

export interface KioskDeviceRepository {
  findById(id: string): Promise<KioskDeviceRecord | null>;

  findByTokenHash(tokenHash: string): Promise<KioskDeviceRecord | null>;

  touchIfActive(id: string, tokenHash: string, lastSeen: Date): Promise<boolean>;
}
