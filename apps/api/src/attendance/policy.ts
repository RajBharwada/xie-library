import type { KioskScanRequest, KioskScanResponse, LibrarySettings } from '@xie-library/shared';

import type { AttendancePerson } from './repositories/person.repository.js';

import type { AttendanceVisitState } from './repositories/visit.repository.js';

export interface AttendancePolicyContext {
  readonly request: Readonly<KioskScanRequest>;
  readonly settings: Readonly<LibrarySettings>;
  readonly person: Readonly<AttendancePerson> | null;
  readonly latestVisit: Readonly<AttendanceVisitState> | null;
  readonly openVisit: Readonly<AttendanceVisitState> | null;
  readonly receivedAt: string;
}

export type AttendanceMutation =
  | { kind: 'none' }
  | {
      kind: 'entry';
      mode: LibrarySettings['scanMode'];
    }
  | {
      kind: 'exit';
      visitId: string;
    };

export interface AttendanceDecision {
  readonly mutation: AttendanceMutation;
  readonly response: KioskScanResponse;
}

export interface AttendancePolicy {
  evaluate(context: AttendancePolicyContext): AttendanceDecision;
}

export class AttendancePolicyUnavailableError extends Error {
  constructor() {
    super('ATTENDANCE_POLICY_NOT_APPROVED');
    this.name = 'AttendancePolicyUnavailableError';
  }
}

export class UnapprovedAttendancePolicy implements AttendancePolicy {
  evaluate(_context: AttendancePolicyContext): AttendanceDecision {
    throw new AttendancePolicyUnavailableError();
  }
}
