export type KioskMode = 'ENTRY_ONLY' | 'ENTRY_EXIT';

export type KioskScanOutcome =
  | 'WELCOME'
  | 'GOODBYE'
  | 'INVALID_ID'
  | 'INACTIVE_ID'
  | 'ALREADY_LOGGED';

export type AttendanceAction = 'ENTRY' | 'EXIT';

export interface KioskPerson {
  firstName: string;
  department: string;
  isActive: boolean;
}

export interface KioskScanDecisionInput {
  person: KioskPerson | null;
  mode: KioskMode;
  hasOpenVisit: boolean;
  lastSuccessfulScanAtMs: number | null;
  lastSuccessfulScanAction: AttendanceAction | null;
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

const ENTRY_ONLY_DUPLICATE_WINDOW_MS = 10 * 60 * 1000;
const ENTRY_EXIT_DUPLICATE_WINDOW_MS = 60 * 1000;

export function decideKioskScan(
  input: KioskScanDecisionInput,
): KioskScanDecision {
  const {
    person,
    mode,
    hasOpenVisit,
    lastSuccessfulScanAtMs,
    lastSuccessfulScanAction,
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
    mode === 'ENTRY_ONLY' || !hasOpenVisit ? 'ENTRY' : 'EXIT';

  const duplicateWindowMs =
    mode === 'ENTRY_ONLY'
      ? ENTRY_ONLY_DUPLICATE_WINDOW_MS
      : ENTRY_EXIT_DUPLICATE_WINDOW_MS;

  const elapsedMs =
    lastSuccessfulScanAtMs === null
      ? null
      : nowMs - lastSuccessfulScanAtMs;

  if (
    lastSuccessfulScanAction === action &&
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
