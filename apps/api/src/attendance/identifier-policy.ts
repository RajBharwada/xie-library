import { KioskScanExchangeSchema } from '@xie-library/shared';

import type { AttendanceDecision, AttendancePolicy, AttendancePolicyContext } from './policy.js';

export class IdentifierAttendancePolicy implements AttendancePolicy {
  constructor(private readonly activePersonPolicy: AttendancePolicy) {}

  evaluate(context: AttendancePolicyContext): AttendanceDecision {
    if (context.person === null) {
      const exchange = KioskScanExchangeSchema.parse({
        request: context.request,
        response: {
          outcome: 'INVALID_ID',
          scannedAt: context.request.scannedAt,
        },
      });

      return {
        mutation: { kind: 'none' },
        response: exchange.response,
      };
    }

    if (!context.person.isActive) {
      const exchange = KioskScanExchangeSchema.parse({
        request: context.request,
        response: {
          outcome: 'INACTIVE_ID',
          scannedAt: context.request.scannedAt,
        },
      });

      return {
        mutation: { kind: 'none' },
        response: exchange.response,
      };
    }

    return this.activePersonPolicy.evaluate(context);
  }
}
