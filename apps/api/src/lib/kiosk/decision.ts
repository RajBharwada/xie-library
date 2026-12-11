
export type KioskMode = 'ENTRY_ONLY' | 'ENTRY_EXIT';

export type KioskScanOutcome =
  | 'WELCOME'
  | 'GOODBYE'
  | 'INVALID_ID'
  | 'INACTIVE_ID'
  | 'ALREADY_LOGGED';

export type AttendanceAction = 'ENTRY' | 'EXIT';

export interface KioskSettings {
  scanMode: 'entry_only' | 'entry_exit';
  duplicateWindowEntryOnlySeconds: number;
  duplicateWindowEntryExitSeconds: number;
  closeTime: string;
}

export interface KioskPerson {
  firstName: string;
  department: string;
  isActive: boolean;
}

export interface KioskScanDecisionInput {
  person: KioskPerson | null;
  settings: KioskSettings;
  hasOpenVisit: boolean;
  lastSuccessfulScanAtMs: number | null;
  nowMs: number;
}

export interface KioskScanDecision {
  outcome: KioskScanOutcome;
  attendanceAction?: AttendanceAction;
  person?: {
    firstName: string;
    department: string;
  };
}

export function decideKioskScan(
  input: KioskScanDecisionInput,
): KioskScanDecision {
  const {
    person,
    settings,
    hasOpenVisit,
    lastSuccessfulScanAtMs,
    nowMs,
  } = input;

  if (person === null) {
    return { outcome: 'INVALID_ID' };
  }

  const displayPerson = {
    firstName: person.firstName,
    department: person.department,
  };

  if (!person.isActive) {
    return {
      outcome: 'INACTIVE_ID',
      person: displayPerson,
    };
  }

  const action: AttendanceAction =
    settings.scanMode === 'entry_only' || !hasOpenVisit
      ? 'ENTRY'
      : 'EXIT';

  const duplicateWindowSeconds =
    settings.scanMode === 'entry_only'
      ? settings.duplicateWindowEntryOnlySeconds
      : settings.duplicateWindowEntryExitSeconds;

  const duplicateWindowMs = duplicateWindowSeconds * 1000;

  const elapsedMs =
    lastSuccessfulScanAtMs === null
      ? null
      : nowMs - lastSuccessfulScanAtMs;

  // Apply duplicate protection regardless of the previous attendance action.
  // Only successful attendance-changing events should update this timestamp.
  if (
    elapsedMs !== null &&
    elapsedMs >= 0 &&
    elapsedMs < duplicateWindowMs
  ) {
    return {
      outcome: 'ALREADY_LOGGED',
      person: displayPerson,
    };
  }

  return {
    outcome: action === 'ENTRY' ? 'WELCOME' : 'GOODBYE',
    attendanceAction: action,
    person: displayPerson,
  };
}
