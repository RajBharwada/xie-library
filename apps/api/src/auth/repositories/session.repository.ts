export interface SessionRecord {
  idHash: string;
  staffId: string;
  createdAt: Date;
  lastSeen: Date;
  expiresAt: Date;
  ip: string | null;
  userAgent: string | null;
}

export interface SessionRepository {
  create(session: SessionRecord): Promise<void>;

  findByHash(idHash: string): Promise<SessionRecord | null>;

  touchIfValid(idHash: string, now: Date, idleCutoff: Date): Promise<boolean>;

  deleteByHash(idHash: string): Promise<void>;

  deleteByStaffId(staffId: string): Promise<number>;

  deleteExpired(now: Date, idleCutoff: Date): Promise<number>;
}
