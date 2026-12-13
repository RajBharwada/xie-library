import type { AttendanceDecision, AttendancePolicy, AttendancePolicyContext } from './policy.js';

type ActivePerson = NonNullable<AttendancePolicyContext['person']>;

type DisplayNameResolver = (person: ActivePerson) => string;

export type CandidatePolicyFailure =
  'OUT_OF_ORDER_SCAN' | 'ATTENDANCE_MODE_TRANSITION_REQUIRED' | 'INVALID_ATTENDANCE_CONTEXT';

export class CandidateAttendancePolicyError extends Error {
  constructor(public readonly code: CandidatePolicyFailure) {
    super(code);
    this.name = 'CandidateAttendancePolicyError';
  }
}

function timestampMicros(value: string): bigint {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?Z$/.exec(value);

  if (match === null || match[1] === undefined) {
    throw new CandidateAttendancePolicyError('INVALID_ATTENDANCE_CONTEXT');
  }

  const seconds = Date.parse(`${match[1]}Z`);

  const fraction = (match[2] ?? '').replace(/0+$/, '');

  if (!Number.isFinite(seconds) || fraction.length > 6) {
    throw new CandidateAttendancePolicyError('INVALID_ATTENDANCE_CONTEXT');
  }

  return BigInt(seconds) * 1000n + BigInt(fraction.padEnd(6, '0'));
}

export class CandidateOperationalAttendancePolicy implements AttendancePolicy {
  constructor(private readonly resolveDisplayName: DisplayNameResolver) {}

  evaluate(context: AttendancePolicyContext): AttendanceDecision {
    const { person, request, settings, latestVisit, openVisit } = context;

    if (person === null || !person.isActive || person.xieId !== request.barcode) {
      throw new CandidateAttendancePolicyError('INVALID_ATTENDANCE_CONTEXT');
    }

    if (
      openVisit !== null &&
      (openVisit.mode !== 'entry_exit' || openVisit.exitAt !== null || openVisit.autoClosed)
    ) {
      throw new CandidateAttendancePolicyError('INVALID_ATTENDANCE_CONTEXT');
    }

    if (
      latestVisit !== null &&
      latestVisit.exitAt !== null &&
      timestampMicros(latestVisit.exitAt) < timestampMicros(latestVisit.entryAt)
    ) {
      throw new CandidateAttendancePolicyError('INVALID_ATTENDANCE_CONTEXT');
    }

    if (settings.scanMode === 'entry_only' && openVisit !== null) {
      throw new CandidateAttendancePolicyError('ATTENDANCE_MODE_TRANSITION_REQUIRED');
    }

    const scannedAt = request.scannedAt;

    const eventTime = timestampMicros(scannedAt);

    const displayPerson = {
      firstName: this.resolveDisplayName(person),
      department: person.department,
    };

    const duplicateWindow =
      settings.scanMode === 'entry_only'
        ? settings.duplicateWindowEntryOnlySeconds
        : settings.duplicateWindowEntryExitSeconds;

    const windowMicros = BigInt(duplicateWindow) * 1_000_000n;

    const previousEvents: bigint[] = [];

    if (latestVisit !== null) {
      previousEvents.push(timestampMicros(latestVisit.exitAt ?? latestVisit.entryAt));
    }

    if (openVisit !== null) {
      previousEvents.push(timestampMicros(openVisit.entryAt));
    }

    const latestEvent = previousEvents.reduce<bigint | null>(
      (latest, current) => (latest === null || current > latest ? current : latest),
      null,
    );

    if (latestEvent !== null) {
      const elapsed = eventTime - latestEvent;

      if (elapsed < 0n) {
        throw new CandidateAttendancePolicyError('OUT_OF_ORDER_SCAN');
      }

      if (elapsed < windowMicros) {
        return {
          mutation: { kind: 'none' },
          response: {
            outcome: 'ALREADY_LOGGED',
            person: displayPerson,
            scannedAt,
          },
        };
      }
    }

    if (openVisit !== null) {
      return {
        mutation: {
          kind: 'exit',
          visitId: openVisit.id,
        },
        response: {
          outcome: 'GOODBYE',
          attendanceAction: 'EXIT',
          person: displayPerson,
          scannedAt,
        },
      };
    }

    return {
      mutation: {
        kind: 'entry',
        mode: settings.scanMode,
      },
      response: {
        outcome: 'WELCOME',
        attendanceAction: 'ENTRY',
        person: displayPerson,
        scannedAt,
      },
    };
  }
}
