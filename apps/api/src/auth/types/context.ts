import type { StaffProfile } from '@xie-library/shared';

export interface AnonymousAuthContext {
  kind: 'anonymous';
}

export interface StaffAuthContext {
  kind: 'staff';
  staff: StaffProfile;
  sessionIdHash: string;
}

export interface KioskAuthContext {
  kind: 'kiosk';
  deviceId: string;
  deviceName: string;
}

export type AuthContext = AnonymousAuthContext | StaffAuthContext | KioskAuthContext;

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext;
  }
}
