# Shared API contracts

## Purpose and authority

`@xie-library/shared` provides executable Zod validation, inferred TypeScript types, constants and reporting utilities. The source under `packages/shared/src` is authoritative for validation behavior. This reference describes the shared-contract work based on commit `fb211ad` and the uncommitted contract changes collected on 2026-12-12. It is not a declaration of deployed HTTP routes or production readiness.

Import from the package root, build with `npm run build:shared`, validate untrusted input with `safeParse`, and use the parsed result. Do not duplicate schemas in consumers. New domain objects reject unknown fields; the existing health schema uses ordinary `z.object`. Required nullable fields must be present even when null. Never log raw credentials or sensitive validation inputs.

## Common semantics

- Device UUIDs and UUIDv4 request identifiers are distinct concepts. Visit IDs are positive decimal strings bounded by signed BIGINT maximum; never convert them to JavaScript numbers.
- XIE IDs and person lookup identifiers are trimmed strings of 1–128 characters. A lookup identifier need not be an XIE ID.
- UTC timestamps require seconds and a Z suffix; fractional seconds are supported. Reporting dates use Asia/Kolkata, not UTC string slicing. Calendar ranges are inclusive. The reporting filter limit is 366 days, not a measured performance guarantee.
- Person types are `student` and `faculty`; attendance modes are `entry_only` and `entry_exit`; sources are `scan` and `manual`. Academic years are integers 1–4. Department and division are trimmed strings bounded at 128 and 32 respectively. Duplicate windows are integer seconds 1–86400.
- Pagination defaults to 50 and permits at most 100 records. Cursor syntax is not cursor authentication. Contextual checks enforce page size, not continuation correctness or cross-page uniqueness.
- Faculty filters cannot specify year or division. Contextual comparisons are exact and case-sensitive after normalization. Database collation and normalization compatibility remain to be verified.

## Staff authentication and people

Staff roles are faculty, librarian and admin; librarian and admin require TOTP. Email is normalized by trimming and lowercasing; OTP and TOTP are six-digit strings. Authentication response schemas do not prove session validity, code consumption or authorization.

Student person records require year and division; faculty records require null for both. Profiles add nullable designation. Search results enforce page size and unique XIE IDs; profile exchanges enforce the requested identity. Search ranking and authorization are backend responsibilities.

## Attendance

Visit records preserve historical person classifications. Entry-only visits have no exit and are not automatically closed. Entry-exit visits are completed when an exit exists, open when no exit exists and autoClosed is false, or automatically closed when no exit exists and autoClosed is true. Exit must not precede entry, including fractional-second precision. Manual entry responses require source manual, null exit and autoClosed false.

Visit exchanges enforce requested page size, unique visit IDs, inclusive IST entry dates and supplied filters. Person visit exchanges additionally enforce the requested XIE ID. They do not prove a committed transaction or historical snapshot persistence.

## Analytics

Counts are nonnegative safe integers; unique visitors cannot exceed visits and must be positive for nonempty groups. Student and faculty counts sum to total visits. Do not sum independent unique counts to obtain a global unique count. Daily rows are unique and chronological (sparse dates allowed); departments and department/year/division tuples are unique. Hourly results contain all 24 ordered hours. Top visitors have unique XIE IDs, positive counts and descending count order; ties are allowed.

Duration statistics exclude entry-only, open and automatically closed visits. The four classifications sum to total visits. Without completed visits, duration statistics are null; otherwise minimum <= average <= maximum. The six histogram buckets are lower-inclusive and upper-exclusive: under_15, 15_to_30, 30_to_60, 60_to_120, 120_to_240, 240_plus. All six are required in order, including zero counts. Counts sum to completed visits; extrema match occupied endpoint buckets. This is the current contract design, subject to consumer adoption.

Contextual analytics checks enforce relevant date, department, year, division, person-type and mode restrictions, and top visitor limits. They do not verify SQL aggregation or consistency across independent responses.

## Operational settings

The complete settings object contains scanMode, duplicateWindowEntryOnlySeconds, duplicateWindowEntryExitSeconds and closeTime (24-hour HH:mm). The aliases share the same schema; updates are full replacement, and the exchange requires equality of request and response. No defaults are inserted. Proposed endpoints are GET/PUT `/api/admin/settings` and GET `/api/kiosk/settings`; these are not established runtime routes. Existing security policy assigns attendance mode management to librarians. Exact field-level permissions must be resolved before integration. Transactional persistence, auditing and lost-update protection remain pending.

## Kiosk scans and device identity

Scan requests contain only scanId, barcode and scannedAt. The uppercase kiosk mode compatibility values are ENTRY_ONLY and ENTRY_EXIT. The response preserves the original scan instant, including equivalent fractional representations.

| Outcome        | Person    | Attendance action |
| -------------- | --------- | ----------------- |
| WELCOME        | Required  | ENTRY             |
| GOODBYE        | Required  | EXIT              |
| ALREADY_LOGGED | Required  | Forbidden         |
| INVALID_ID     | Forbidden | Forbidden         |
| INACTIVE_ID    | Forbidden | Forbidden         |

Display person contains only firstName and department. Consumers expecting person details on INACTIVE_ID must migrate.

Device identity consists of deviceId and deviceName. Names are trimmed, limited to 1–128 Unicode code points and reject NUL and unpaired surrogates. The token schema accepts canonical unpadded Base64URL encoding of 32 bytes (43 characters), without trimming. Syntax is not proof of entropy or authenticity. The proposed GET `/api/kiosk/me` returns a device identity wrapper derived from authenticated server context. The management profile adds isActive, nullable lastSeen and createdAt; lastSeen cannot precede creation. No public identity or profile contains a token or hash.

## Runtime security and integration obligations

- Authenticate device credentials through `x-kiosk-token` over HTTPS; generate credentials securely, store SHA-256 hashes and never log secrets. Deny inactive or revoked devices. Staff and kiosk authentication remain separate.
- Rotation preserves the stable device UUID; replacement receives a distinct UUID. Atomic lifecycle operations, authorization, auditing and in-flight request policy remain pending.
- Scope every offline queue operation to the stable authenticated UUID. Preserve ownership on rotation, isolate replacement devices, quarantine unowned legacy records and prevent stale synchronization from submitting under a new identity. Do not store credentials in queue records. Browser-local isolation is not a security boundary against same-origin scripts.
- Preserve original scanId, barcode and scannedAt on retry. Backend idempotency uses `(device_id, scan_id)` with device_id from authenticated context. Atomic attendance processing and replay correctness require runtime verification. HTTP 408, 425 and 429 must not be classified as permanent rejection solely because they are 4xx. Locally queued scans are not confirmed attendance.
- Verify database timestamp serialization, historical snapshots, duplicate windows, automatic closing, librarian approval, cursor integrity, SQL performance, physical scanners and browser behavior before production use.

## Verification baseline

The historical pre-review shared-contract baseline is 128 runtime exports, 110 public validation schemas (including 14 contextual exchange schemas), 4,501 shared tests and 5,027 repository tests across 55 files. These are recorded development results, not live runtime verification. Run `npm run build:shared`, `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm test` when changing contracts.

## Public runtime export inventory

The following inventory is extracted from the collected source declarations. Contextual exchange schemas validate request/response relationships and are not additional HTTP wrappers. Aliases are listed separately. Internal helpers that are not exported through the canonical package root are excluded from the public inventory.

The corrected PR #19 package exposes 129 runtime exports:
110 validation schemas, including 14 contextual exchange schemas,
six public functions, and 13 other runtime values.

The only additional runtime export is `compareUtcTimestamps`.
All 128 historical runtime export names remain available.

These counts were verified against the compiled shared package
during the post-review compatibility audit. They do not replace
the historical test execution counts.

### `common/identifiers.ts`

- `UuidSchema`
- `RequestIdSchema`
- `XieIdSchema`
- `PersonIdentifierSchema`
- `VisitIdSchema`

### `common/dates.ts`

- `REPORTING_TIMEZONE`
- `getReportingDate`
- `inclusiveCalendarDays`
- `tryGetReportingDate`
- `UtcTimestampSchema`
- `CalendarDateSchema`
- `ClockTimeSchema`
- `DateRangeSchema`

### `common/timestamp-comparison.ts`

- `compareUtcTimestamps`

### `common/domain.ts`

- `ATTENDANCE_MODES`
- `ATTENDANCE_SOURCES`
- `PERSON_TYPES`
- `PersonTypeSchema`
- `AttendanceModeSchema`
- `AttendanceSourceSchema`
- `DepartmentSchema`
- `AcademicYearSchema`
- `DivisionSchema`
- `DuplicateWindowSecondsSchema`

### `common/errors.ts`

- `ErrorCodeSchema`
- `ErrorMessageSchema`
- `ApiErrorSchema`
- `ApiErrorResponseSchema`

### `common/pagination.ts`

- `DEFAULT_PAGE_SIZE`
- `MAX_PAGE_SIZE`
- `CursorSchema`
- `PageSizeSchema`
- `PageSizeQuerySchema`
- `PaginationQuerySchema`
- `PaginationResponseSchema`

### `common/filters.ts`

- `MAX_REPORTING_RANGE_DAYS`
- `ReportingFilterShape`
- `AcademicYearQuerySchema`
- `ReportingFiltersSchema`

### `auth/roles.ts`

- `STAFF_ROLES`
- `TOTP_REQUIRED_ROLES`
- `requiresTotp`
- `StaffRoleSchema`

### `auth/contracts.ts`

- `EmailSchema`
- `OtpCodeSchema`
- `TotpCodeSchema`
- `StaffProfileSchema`
- `RequestCodeRequestSchema`
- `RequestCodeResponseSchema`
- `VerifyCodeRequestSchema`
- `VerifyCodeResponseSchema`
- `VerifyTotpRequestSchema`
- `VerifyTotpResponseSchema`
- `AuthMeResponseSchema`
- `LogoutResponseSchema`

### `people/contracts.ts`

- `StudentPersonSchema`
- `FacultyPersonSchema`
- `PersonSummarySchema`
- `PersonProfileSchema`
- `PersonParamsSchema`
- `PeopleSearchQuerySchema`
- `PeopleSearchResponseSchema`
- `PersonProfileResponseSchema`
- `PeopleSearchExchangeSchema`
- `PersonProfileExchangeSchema`

### `attendance/contracts.ts`

- `VisitRecordSchema`
- `VisitsQuerySchema`
- `VisitsResponseSchema`
- `PersonVisitsQuerySchema`
- `PersonVisitsResponseSchema`
- `ManualEntryRequestSchema`
- `ManualEntryResponseSchema`
- `VisitsExchangeSchema`
- `PersonVisitsExchangeSchema`

### `analytics/common.ts`

- `AnalyticsCountSchema`
- `DurationMinutesSchema`
- `NullableDurationMinutesSchema`
- `AnalyticsHourSchema`
- `AnalyticsCountBreakdownSchema`

### `analytics/contracts.ts`

- `DURATION_BUCKETS`
- `getDurationBucket`
- `AnalyticsQuerySchema`
- `AnalyticsSummaryResponseSchema`
- `DailyAnalyticsRowSchema`
- `DailyAnalyticsResponseSchema`
- `DepartmentAnalyticsRowSchema`
- `DepartmentAnalyticsResponseSchema`
- `DivisionAnalyticsRowSchema`
- `DivisionAnalyticsResponseSchema`
- `HourlyAnalyticsRowSchema`
- `HourlyAnalyticsResponseSchema`
- `DurationAnalyticsResponseSchema`
- `TopVisitorsLimitSchema`
- `TopVisitorsQuerySchema`
- `TopVisitorSchema`
- `TopVisitorsResponseSchema`
- `DurationBucketSchema`
- `DurationDistributionRowSchema`
- `DurationDistributionResponseSchema`
- `AnalyticsSummaryExchangeSchema`
- `DailyAnalyticsExchangeSchema`
- `DepartmentAnalyticsExchangeSchema`
- `DivisionAnalyticsExchangeSchema`
- `HourlyAnalyticsExchangeSchema`
- `DurationAnalyticsExchangeSchema`
- `DurationDistributionExchangeSchema`
- `TopVisitorsExchangeSchema`

### `settings/contracts.ts`

- `LibrarySettingsSchema`
- `KioskSettingsSchema`
- `SettingsResponseSchema`
- `UpdateSettingsRequestSchema`
- `UpdateSettingsResponseSchema`
- `UpdateSettingsExchangeSchema`

### `kiosk/contracts.ts`

- `KioskModeSchema`
- `KioskScanOutcomeSchema`
- `KioskAttendanceActionSchema`
- `KioskScanRequestSchema`
- `KioskDisplayPersonSchema`
- `KioskScanResponseSchema`
- `KioskScanExchangeSchema`

### `kiosk/device-contracts.ts`

- `KioskDeviceIdSchema`
- `KioskDeviceNameSchema`
- `KioskDeviceTokenSchema`
- `KioskDeviceIdentitySchema`
- `KioskDeviceMeResponseSchema`
- `KioskDeviceProfileSchema`

### `index.ts`

- `APP_NAME`
- `APP_VERSION`
- `HealthResponseSchema`

## Exact validation reference

The following source snapshot is included for field-level definitions and refinements. The appendix includes both public and internal implementation modules. Public availability is determined by the canonical package entry point, not by inclusion in this appendix. The live TypeScript source takes precedence over this snapshot.

### Source: `common/identifiers.ts`

```ts
import { z } from 'zod';

export const UuidSchema = z.uuid();

export const RequestIdSchema = z.uuid({ version: 'v4' });

export const XieIdSchema = z.string().trim().min(1).max(128);

export const PersonIdentifierSchema = z.string().trim().min(1).max(128);

export const VisitIdSchema = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => value.length < 19 || value <= '9223372036854775807', {
    message: 'Visit identifier exceeds supported range',
  });

export type Uuid = z.infer<typeof UuidSchema>;

export type RequestId = z.infer<typeof RequestIdSchema>;

export type XieId = z.infer<typeof XieIdSchema>;

export type PersonIdentifier = z.infer<typeof PersonIdentifierSchema>;

export type VisitId = z.infer<typeof VisitIdSchema>;
```

### Source: `common/dates.ts`

```ts
import { z } from 'zod';

export const REPORTING_TIMEZONE = 'Asia/Kolkata' as const;

export const UtcTimestampSchema = z.iso.datetime({
  offset: false,
  local: false,
});

export const CalendarDateSchema = z.iso.date();

export const ClockTimeSchema = z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/);

export const DateRangeSchema = z
  .strictObject({
    from: CalendarDateSchema,
    to: CalendarDateSchema,
  })
  .refine(({ from, to }) => from <= to, {
    message: 'Start date must not be after end date',
    path: ['to'],
  });

const MILLISECONDS_PER_DAY = 86_400_000;

/**
 * Counts both endpoints of a valid calendar date range.
 * UTC midnight is used only for timezone-independent calendar arithmetic.
 */
export function inclusiveCalendarDays(from: string, to: string): number {
  const range = DateRangeSchema.parse({ from, to });

  const start = Date.parse(`${range.from}T00:00:00.000Z`);
  const end = Date.parse(`${range.to}T00:00:00.000Z`);

  return (end - start) / MILLISECONDS_PER_DAY + 1;
}

const reportingDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: REPORTING_TIMEZONE,
  calendar: 'gregory',
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  era: 'short',
});

const reportingCommonEra = reportingDateFormatter
  .formatToParts(new Date('2000-01-01T12:00:00Z'))
  .find((part) => part.type === 'era')?.value;

const reportingBeforeCommonEra = reportingDateFormatter
  .formatToParts(new Date('0000-01-01T12:00:00Z'))
  .find((part) => part.type === 'era')?.value;

/**
 * Converts a UTC timestamp into its calendar date in the reporting timezone.
 *
 * Throws for invalid timestamps or dates outside the supported calendar range.
 */
export function getReportingDate(timestamp: string): string {
  const validatedTimestamp = UtcTimestampSchema.parse(timestamp);
  const date = new Date(validatedTimestamp);

  if (!Number.isFinite(date.getTime())) {
    throw new RangeError('Invalid reporting timestamp');
  }

  const parts = reportingDateFormatter.formatToParts(date);

  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  const era = parts.find((part) => part.type === 'era')?.value;

  if (
    !year ||
    !month ||
    !day ||
    !era ||
    !reportingCommonEra ||
    !reportingBeforeCommonEra ||
    reportingCommonEra === reportingBeforeCommonEra ||
    (era !== reportingCommonEra && era !== reportingBeforeCommonEra)
  ) {
    throw new RangeError('Unable to determine reporting date');
  }

  const numericYear = Number(year);

  if (!Number.isSafeInteger(numericYear) || numericYear < 1) {
    throw new RangeError('Invalid reporting calendar year');
  }

  const calendarYear = era === reportingBeforeCommonEra ? 1 - numericYear : numericYear;

  if (calendarYear < 0 || calendarYear > 9999) {
    throw new RangeError('Reporting date exceeds supported calendar range');
  }

  return CalendarDateSchema.parse(`${String(calendarYear).padStart(4, '0')}-${month}-${day}`);
}

/**
 * Safely converts untrusted input into a reporting calendar date.
 *
 * Returns null when the timestamp or resulting calendar date is invalid.
 */
export function tryGetReportingDate(timestamp: unknown): string | null {
  const result = UtcTimestampSchema.safeParse(timestamp);

  if (!result.success) {
    return null;
  }

  try {
    return getReportingDate(result.data);
  } catch (error) {
    if (error instanceof RangeError || error instanceof z.ZodError) {
      return null;
    }

    throw error;
  }
}

export type UtcTimestamp = z.infer<typeof UtcTimestampSchema>;

export type CalendarDate = z.infer<typeof CalendarDateSchema>;

export type ClockTime = z.infer<typeof ClockTimeSchema>;

export type DateRange = z.infer<typeof DateRangeSchema>;
```

### Source: `common/domain.ts`

```ts
import { z } from 'zod';

export const PERSON_TYPES = ['student', 'faculty'] as const;

export const PersonTypeSchema = z.enum(PERSON_TYPES);

export const ATTENDANCE_MODES = ['entry_only', 'entry_exit'] as const;

export const AttendanceModeSchema = z.enum(ATTENDANCE_MODES);

export const ATTENDANCE_SOURCES = ['scan', 'manual'] as const;

export const AttendanceSourceSchema = z.enum(ATTENDANCE_SOURCES);

export const DepartmentSchema = z.string().trim().min(1).max(128);

export const AcademicYearSchema = z.number().int().min(1).max(4);

export const DivisionSchema = z.string().trim().min(1).max(32);

export const DuplicateWindowSecondsSchema = z.number().int().min(1).max(86400);

export type PersonType = z.infer<typeof PersonTypeSchema>;

export type AttendanceMode = z.infer<typeof AttendanceModeSchema>;

export type AttendanceSource = z.infer<typeof AttendanceSourceSchema>;

export type AcademicYear = z.infer<typeof AcademicYearSchema>;
```

### Source: `common/errors.ts`

```ts
import { z } from 'zod';

export const ErrorCodeSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/);

export const ErrorMessageSchema = z
  .string()
  .min(1)
  .max(512)
  .refine((value) => value.trim().length > 0);

export const ApiErrorSchema = z.strictObject({
  code: ErrorCodeSchema,
  message: ErrorMessageSchema,
});

export const ApiErrorResponseSchema = z.strictObject({
  error: ApiErrorSchema,
});

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export type ApiError = z.infer<typeof ApiErrorSchema>;

export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
```

### Source: `common/pagination.ts`

```ts
import { z } from 'zod';

export const DEFAULT_PAGE_SIZE = 50;

export const MAX_PAGE_SIZE = 100;

export const CursorSchema = z
  .string()
  .min(1)
  .max(2048)
  .regex(/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/);

export const PageSizeSchema = z.number().int().min(1).max(MAX_PAGE_SIZE);

export const PageSizeQuerySchema = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-9][0-9]{0,2}$/)
      .transform(Number),
  ])
  .pipe(PageSizeSchema)
  .default(DEFAULT_PAGE_SIZE);

export const PaginationQuerySchema = z.strictObject({
  limit: PageSizeQuerySchema,
  cursor: CursorSchema.optional(),
});

export const PaginationResponseSchema = z.strictObject({
  nextCursor: CursorSchema.nullable(),
});

export type Cursor = z.infer<typeof CursorSchema>;

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export type PaginationResponse = z.infer<typeof PaginationResponseSchema>;
```

### Source: `common/pagination-context.ts`

```ts
import type { z } from 'zod';

export function validatePageLimit(
  limit: number,
  recordCount: number,
  collection: string,
  ctx: z.RefinementCtx,
): void {
  if (recordCount > limit) {
    ctx.addIssue({
      code: 'custom',
      path: ['response', collection],
      message: 'Response record count must not exceed the requested limit',
    });
  }
}
```

### Source: `common/filters.ts`

```ts
import { z } from 'zod';

import {
  AcademicYearSchema,
  AttendanceModeSchema,
  DepartmentSchema,
  DivisionSchema,
  PersonTypeSchema,
} from './domain.js';

import { CalendarDateSchema, inclusiveCalendarDays } from './dates.js';

export const MAX_REPORTING_RANGE_DAYS = 366;

export const AcademicYearQuerySchema = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-4]$/)
      .transform(Number),
  ])
  .pipe(AcademicYearSchema);

export const ReportingFilterShape = {
  from: CalendarDateSchema,
  to: CalendarDateSchema,
  personType: PersonTypeSchema.optional(),
  department: DepartmentSchema.optional(),
  year: AcademicYearQuerySchema.optional(),
  division: DivisionSchema.optional(),
  mode: AttendanceModeSchema.optional(),
};

export const ReportingFiltersSchema = z
  .strictObject(ReportingFilterShape)
  .superRefine((filters, ctx) => {
    if (filters.from > filters.to) {
      ctx.addIssue({
        code: 'custom',
        message: 'Start date must not be after end date',
        path: ['to'],
      });
    } else if (
      CalendarDateSchema.safeParse(filters.from).success &&
      CalendarDateSchema.safeParse(filters.to).success &&
      inclusiveCalendarDays(filters.from, filters.to) > MAX_REPORTING_RANGE_DAYS
    ) {
      ctx.addIssue({
        code: 'custom',
        message: `Reporting range must not exceed ${MAX_REPORTING_RANGE_DAYS} calendar days`,
        path: ['to'],
      });
    }

    if (filters.personType === 'faculty') {
      if (filters.year !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'Academic year does not apply to faculty',
          path: ['year'],
        });
      }

      if (filters.division !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'Division does not apply to faculty',
          path: ['division'],
        });
      }
    }
  });

export type ReportingFilters = z.infer<typeof ReportingFiltersSchema>;
```

### Source: `common/timestamp-comparison.ts`

```ts
import { UtcTimestampSchema } from './dates.js';

/**
 * Compares validated UTC timestamps without losing fractional-second precision.
 *
 * Returns:
 * - -1 when left precedes right
 * -  0 when both represent the same instant
 * -  1 when left follows right
 * - null when either timestamp is invalid
 */
export function compareUtcTimestamps(left: unknown, right: unknown): -1 | 0 | 1 | null {
  const parsedLeft = UtcTimestampSchema.safeParse(left);
  const parsedRight = UtcTimestampSchema.safeParse(right);

  if (!parsedLeft.success || !parsedRight.success) {
    return null;
  }

  const leftTimestamp = parsedLeft.data;
  const rightTimestamp = parsedRight.data;

  const leftWholeSeconds = leftTimestamp.slice(0, 19);
  const rightWholeSeconds = rightTimestamp.slice(0, 19);

  if (leftWholeSeconds < rightWholeSeconds) {
    return -1;
  }

  if (leftWholeSeconds > rightWholeSeconds) {
    return 1;
  }

  const leftFraction = leftTimestamp.slice(19, -1).replace(/^\./, '');
  const rightFraction = rightTimestamp.slice(19, -1).replace(/^\./, '');

  const precision = Math.max(leftFraction.length, rightFraction.length);

  const normalizedLeft = leftFraction.padEnd(precision, '0');
  const normalizedRight = rightFraction.padEnd(precision, '0');

  if (normalizedLeft < normalizedRight) {
    return -1;
  }

  if (normalizedLeft > normalizedRight) {
    return 1;
  }

  return 0;
}
```

### Source: `auth/roles.ts`

```ts
import { z } from 'zod';

export const STAFF_ROLES = ['faculty', 'librarian', 'admin'] as const;

export const StaffRoleSchema = z.enum(STAFF_ROLES);

export type StaffRole = z.infer<typeof StaffRoleSchema>;

export const TOTP_REQUIRED_ROLES: readonly StaffRole[] = ['librarian', 'admin'];

export function requiresTotp(role: StaffRole): boolean {
  return TOTP_REQUIRED_ROLES.includes(role);
}
```

### Source: `auth/contracts.ts`

```ts
import { z } from 'zod';

import { StaffRoleSchema } from './roles.js';

export const EmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const OtpCodeSchema = z.string().regex(/^[0-9]{6}$/);

export const TotpCodeSchema = z.string().regex(/^[0-9]{6}$/);

export const StaffProfileSchema = z.strictObject({
  id: z.uuid(),
  xieId: z.string().min(1),
  fullName: z.string().min(1),
  email: EmailSchema,
  role: StaffRoleSchema,
});

export const RequestCodeRequestSchema = z.strictObject({
  email: EmailSchema,
});

export const RequestCodeResponseSchema = z.strictObject({
  message: z.literal('If the account is eligible, a verification code will be sent.'),
});

export const VerifyCodeRequestSchema = z.strictObject({
  email: EmailSchema,
  code: OtpCodeSchema,
});

export const VerifyCodeResponseSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('authenticated'),
    staff: StaffProfileSchema,
  }),

  z.strictObject({
    status: z.literal('totp_required'),
  }),
]);

export const VerifyTotpRequestSchema = z.strictObject({
  code: TotpCodeSchema,
});

export const VerifyTotpResponseSchema = z.strictObject({
  status: z.literal('authenticated'),
  staff: StaffProfileSchema,
});

export const AuthMeResponseSchema = z.strictObject({
  staff: StaffProfileSchema,
});

export const LogoutResponseSchema = z.strictObject({
  status: z.literal('logged_out'),
});

export type StaffProfile = z.infer<typeof StaffProfileSchema>;

export type RequestCodeRequest = z.infer<typeof RequestCodeRequestSchema>;

export type RequestCodeResponse = z.infer<typeof RequestCodeResponseSchema>;

export type VerifyCodeRequest = z.infer<typeof VerifyCodeRequestSchema>;

export type VerifyCodeResponse = z.infer<typeof VerifyCodeResponseSchema>;

export type VerifyTotpRequest = z.infer<typeof VerifyTotpRequestSchema>;

export type VerifyTotpResponse = z.infer<typeof VerifyTotpResponseSchema>;

export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

export type LogoutResponse = z.infer<typeof LogoutResponseSchema>;
```

### Source: `people/contracts.ts`

```ts
import { z } from 'zod';

import { XieIdSchema } from '../common/identifiers.js';

import { AcademicYearSchema, DepartmentSchema, DivisionSchema } from '../common/domain.js';

import { CursorSchema, PageSizeQuerySchema } from '../common/pagination.js';

import { validatePageLimit } from '../common/pagination-context.js';

const PersonBaseShape = {
  xieId: XieIdSchema,
  fullName: z.string().trim().min(1).max(250),
  department: DepartmentSchema,
  isActive: z.boolean(),
};

export const StudentPersonSchema = z.strictObject({
  ...PersonBaseShape,
  personType: z.literal('student'),
  year: AcademicYearSchema,
  division: DivisionSchema,
});

export const FacultyPersonSchema = z.strictObject({
  ...PersonBaseShape,
  personType: z.literal('faculty'),
  year: z.null(),
  division: z.null(),
});

export const PersonSummarySchema = z.discriminatedUnion('personType', [
  StudentPersonSchema,
  FacultyPersonSchema,
]);

export const PersonProfileSchema = z.discriminatedUnion('personType', [
  StudentPersonSchema.extend({
    designation: z.string().trim().min(1).nullable(),
  }),
  FacultyPersonSchema.extend({
    designation: z.string().trim().min(1).nullable(),
  }),
]);

export const PersonParamsSchema = z.strictObject({
  xieId: XieIdSchema,
});

export const PeopleSearchQuerySchema = z.strictObject({
  q: z.string().trim().min(2).max(128),
  limit: PageSizeQuerySchema,
  cursor: CursorSchema.optional(),
});

export const PeopleSearchResponseSchema = z.strictObject({
  people: z.array(PersonSummarySchema).max(100),
  nextCursor: CursorSchema.nullable(),
});

export const PersonProfileResponseSchema = z.strictObject({
  person: PersonProfileSchema,
});

export type StudentPerson = z.infer<typeof StudentPersonSchema>;

export type FacultyPerson = z.infer<typeof FacultyPersonSchema>;

export type PersonSummary = z.infer<typeof PersonSummarySchema>;

export type PersonProfile = z.infer<typeof PersonProfileSchema>;

export type PersonParams = z.infer<typeof PersonParamsSchema>;

export type PeopleSearchQuery = z.infer<typeof PeopleSearchQuerySchema>;

export type PeopleSearchResponse = z.infer<typeof PeopleSearchResponseSchema>;

export type PersonProfileResponse = z.infer<typeof PersonProfileResponseSchema>;

export const PeopleSearchExchangeSchema = z
  .strictObject({
    query: PeopleSearchQuerySchema,
    response: PeopleSearchResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    validatePageLimit(query.limit, response.people.length, 'people', ctx);

    const seenXieIds = new Set<string>();

    for (const [index, person] of response.people.entries()) {
      if (seenXieIds.has(person.xieId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['response', 'people', index, 'xieId'],
          message: 'Duplicate person identifier',
        });
      }

      seenXieIds.add(person.xieId);
    }
  });

export type PeopleSearchExchange = z.infer<typeof PeopleSearchExchangeSchema>;

export const PersonProfileExchangeSchema = z
  .strictObject({
    params: PersonParamsSchema,
    response: PersonProfileResponseSchema,
  })
  .superRefine(({ params, response }, ctx) => {
    if (response.person.xieId !== params.xieId) {
      ctx.addIssue({
        code: 'custom',
        path: ['response', 'person', 'xieId'],
        message: 'Person profile does not match the requested identifier',
      });
    }
  });

export type PersonProfileExchange = z.infer<typeof PersonProfileExchangeSchema>;
```

### Source: `attendance/contracts.ts`

```ts
import { z } from 'zod';

import { compareUtcTimestamps } from '../common/timestamp-comparison.js';

import {
  PersonIdentifierSchema,
  RequestIdSchema,
  VisitIdSchema,
  XieIdSchema,
} from '../common/identifiers.js';

import {
  AttendanceModeSchema,
  AttendanceSourceSchema,
  AcademicYearSchema,
  DepartmentSchema,
  DivisionSchema,
} from '../common/domain.js';

import { UtcTimestampSchema, tryGetReportingDate } from '../common/dates.js';

import { CursorSchema, PaginationQuerySchema } from '../common/pagination.js';

import { validatePageLimit } from '../common/pagination-context.js';

import { ReportingFiltersSchema } from '../common/filters.js';

import { PersonParamsSchema } from '../people/contracts.js';

const VisitBaseShape = {
  id: VisitIdSchema,
  xieId: XieIdSchema,
  fullName: z.string().trim().min(1).max(250),
  department: DepartmentSchema,
  entryAt: UtcTimestampSchema,
  exitAt: UtcTimestampSchema.nullable(),
  source: AttendanceSourceSchema,
  mode: AttendanceModeSchema,
  autoClosed: z.boolean(),
};

const StudentVisitSchema = z.strictObject({
  ...VisitBaseShape,
  personType: z.literal('student'),
  year: AcademicYearSchema,
  division: DivisionSchema,
});

const FacultyVisitSchema = z.strictObject({
  ...VisitBaseShape,
  personType: z.literal('faculty'),
  year: z.null(),
  division: z.null(),
});

export const VisitRecordSchema = z
  .discriminatedUnion('personType', [StudentVisitSchema, FacultyVisitSchema])
  .superRefine((visit, ctx) => {
    if (visit.exitAt !== null && compareUtcTimestamps(visit.exitAt, visit.entryAt) === -1) {
      ctx.addIssue({
        code: 'custom',
        path: ['exitAt'],
        message: 'Exit must not precede entry',
      });
    }

    if (visit.mode === 'entry_only' && (visit.exitAt !== null || visit.autoClosed)) {
      ctx.addIssue({
        code: 'custom',
        path: ['mode'],
        message: 'Entry-only visits cannot contain exit information',
      });
    }

    if (visit.autoClosed && visit.exitAt !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['autoClosed'],
        message: 'Automatically closed visits cannot contain an exit timestamp',
      });
    }
  });

export const VisitsQuerySchema = ReportingFiltersSchema.safeExtend({
  ...PaginationQuerySchema.shape,
});

export const VisitsResponseSchema = z.strictObject({
  visits: z.array(VisitRecordSchema).max(100),
  nextCursor: CursorSchema.nullable(),
});

export const PersonVisitsQuerySchema = VisitsQuerySchema;

export const PersonVisitsResponseSchema = VisitsResponseSchema;

export const ManualEntryRequestSchema = z.strictObject({
  requestId: RequestIdSchema,
  identifier: PersonIdentifierSchema,
});

export const ManualEntryResponseSchema = z.strictObject({
  visit: VisitRecordSchema.refine(
    (visit) => visit.source === 'manual' && visit.exitAt === null && !visit.autoClosed,
    {
      message: 'Invalid manual entry result',
    },
  ),
});

export type VisitRecord = z.infer<typeof VisitRecordSchema>;

export type VisitsQuery = z.infer<typeof VisitsQuerySchema>;

export type VisitsResponse = z.infer<typeof VisitsResponseSchema>;

export type PersonVisitsQuery = z.infer<typeof PersonVisitsQuerySchema>;

export type PersonVisitsResponse = z.infer<typeof PersonVisitsResponseSchema>;

export type ManualEntryRequest = z.infer<typeof ManualEntryRequestSchema>;

export type ManualEntryResponse = z.infer<typeof ManualEntryResponseSchema>;

export const VisitsExchangeSchema = z
  .strictObject({
    query: VisitsQuerySchema,
    response: VisitsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    validatePageLimit(query.limit, response.visits.length, 'visits', ctx);

    const seenVisitIds = new Set<string>();

    for (const [index, visit] of response.visits.entries()) {
      const path = ['response', 'visits', index];

      if (seenVisitIds.has(visit.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'id'],
          message: 'Duplicate visit identifier',
        });
      }

      seenVisitIds.add(visit.id);

      const reportingDate = tryGetReportingDate(visit.entryAt);

      if (reportingDate === null) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'entryAt'],
          message: 'Unable to determine visit reporting date',
        });
      } else if (reportingDate < query.from || reportingDate > query.to) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, 'entryAt'],
          message: 'Visit falls outside the requested reporting range',
        });
      }

      const filterFields = ['personType', 'department', 'year', 'division', 'mode'] as const;

      for (const field of filterFields) {
        const expected = query[field];

        if (expected !== undefined && visit[field] !== expected) {
          ctx.addIssue({
            code: 'custom',
            path: [...path, field],
            message: `Visit does not match the requested ${field} filter`,
          });
        }
      }
    }
  });

export const PersonVisitsExchangeSchema = VisitsExchangeSchema.safeExtend({
  params: PersonParamsSchema,
}).superRefine(({ params, response }, ctx) => {
  for (const [index, visit] of response.visits.entries()) {
    if (visit.xieId !== params.xieId) {
      ctx.addIssue({
        code: 'custom',
        path: ['response', 'visits', index, 'xieId'],
        message: 'Visit does not belong to the requested person',
      });
    }
  }
});

export type VisitsExchange = z.infer<typeof VisitsExchangeSchema>;

export type PersonVisitsExchange = z.infer<typeof PersonVisitsExchangeSchema>;
```

### Source: `analytics/common.ts`

```ts
import { z } from 'zod';

export const AnalyticsCountSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const DurationMinutesSchema = z.number().finite().nonnegative();

export const NullableDurationMinutesSchema = DurationMinutesSchema.nullable();

export const AnalyticsHourSchema = z.number().int().min(0).max(23);

export const AnalyticsCountBreakdownSchema = z
  .strictObject({
    totalVisits: AnalyticsCountSchema,
    uniqueVisitors: AnalyticsCountSchema,
    studentVisits: AnalyticsCountSchema,
    facultyVisits: AnalyticsCountSchema,
  })
  .superRefine((value, ctx) => {
    if (value.studentVisits + value.facultyVisits !== value.totalVisits) {
      ctx.addIssue({
        code: 'custom',
        path: ['totalVisits'],
        message: 'Visit breakdown does not match total visits',
      });
    }

    if (value.uniqueVisitors > value.totalVisits) {
      ctx.addIssue({
        code: 'custom',
        path: ['uniqueVisitors'],
        message: 'Unique visitors cannot exceed total visits',
      });
    }

    if (value.totalVisits > 0 && value.uniqueVisitors === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['uniqueVisitors'],
        message: 'Nonempty visits must contain visitors',
      });
    }
  });

export type AnalyticsCountBreakdown = z.infer<typeof AnalyticsCountBreakdownSchema>;
```

### Source: `analytics/context.ts`

```ts
import type { z } from 'zod';

import type { ReportingFilters } from '../common/filters.js';

type IssuePath = (string | number)[];

type PersonTypeCounts = {
  studentVisits: number;
  facultyVisits: number;
};

type DurationClassifications = {
  entryOnlyVisits: number;
  completedVisits: number;
  openVisits: number;
  autoClosedVisits: number;
};

type DivisionIdentity = {
  department: string;
  year: number;
  division: string;
  totalVisits: number;
};

export function validatePersonTypeCounts(
  query: ReportingFilters,
  counts: PersonTypeCounts,
  path: IssuePath,
  ctx: z.RefinementCtx,
): void {
  const studentsOnly =
    query.personType === 'student' || query.year !== undefined || query.division !== undefined;

  if (studentsOnly && counts.facultyVisits !== 0) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'facultyVisits'],
      message: 'Faculty visits are excluded by the requested filters',
    });
  }

  if (query.personType === 'faculty' && counts.studentVisits !== 0) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'studentVisits'],
      message: 'Student visits are excluded by the requested filters',
    });
  }
}

export function validateReportingDate(
  query: ReportingFilters,
  date: string,
  path: IssuePath,
  ctx: z.RefinementCtx,
): void {
  if (date < query.from || date > query.to) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: 'Analytics date falls outside the requested reporting range',
    });
  }
}

export function validateDepartmentFilter(
  query: ReportingFilters,
  department: string,
  path: IssuePath,
  ctx: z.RefinementCtx,
): void {
  if (query.department !== undefined && department !== query.department) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: 'Department does not match the requested filter',
    });
  }
}

export function validateDivisionFilters(
  query: ReportingFilters,
  row: DivisionIdentity,
  path: IssuePath,
  ctx: z.RefinementCtx,
): void {
  validateDepartmentFilter(query, row.department, [...path, 'department'], ctx);

  if (query.year !== undefined && row.year !== query.year) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'year'],
      message: 'Academic year does not match the requested filter',
    });
  }

  if (query.division !== undefined && row.division !== query.division) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'division'],
      message: 'Division does not match the requested filter',
    });
  }

  if (query.personType === 'faculty' && row.totalVisits !== 0) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'totalVisits'],
      message: 'Faculty visits cannot contribute to student division analytics',
    });
  }
}

export function validateDurationMode(
  query: ReportingFilters,
  response: DurationClassifications,
  path: IssuePath,
  ctx: z.RefinementCtx,
): void {
  if (query.mode === 'entry_only') {
    const excludedFields = ['completedVisits', 'openVisits', 'autoClosedVisits'] as const;

    for (const field of excludedFields) {
      if (response[field] !== 0) {
        ctx.addIssue({
          code: 'custom',
          path: [...path, field],
          message: 'Visit classification is excluded by entry-only mode',
        });
      }
    }
  }

  if (query.mode === 'entry_exit' && response.entryOnlyVisits !== 0) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, 'entryOnlyVisits'],
      message: 'Entry-only visits are excluded by entry-exit mode',
    });
  }
}
```

### Source: `analytics/contracts.ts`

```ts
import { z } from 'zod';

import { validatePageLimit } from '../common/pagination-context.js';

import {
  validateDepartmentFilter,
  validateDivisionFilters,
  validateDurationMode,
  validatePersonTypeCounts,
  validateReportingDate,
} from './context.js';

import { CalendarDateSchema } from '../common/dates.js';

import { AcademicYearSchema, DepartmentSchema, DivisionSchema } from '../common/domain.js';

import { XieIdSchema } from '../common/identifiers.js';

import { ReportingFiltersSchema } from '../common/filters.js';

import {
  AnalyticsCountSchema,
  AnalyticsCountBreakdownSchema,
  AnalyticsHourSchema,
  DurationMinutesSchema,
  NullableDurationMinutesSchema,
} from './common.js';

export const AnalyticsQuerySchema = ReportingFiltersSchema;

export const AnalyticsSummaryResponseSchema = AnalyticsCountBreakdownSchema.safeExtend({
  averageDurationMinutes: NullableDurationMinutesSchema,
}).superRefine((summary, ctx) => {
  if (summary.totalVisits === 0 && summary.averageDurationMinutes !== null) {
    ctx.addIssue({
      code: 'custom',
      path: ['averageDurationMinutes'],
      message: 'Average duration must be null when there are no visits',
    });
  }
});

export const DailyAnalyticsRowSchema = AnalyticsCountBreakdownSchema.safeExtend({
  date: CalendarDateSchema,
});

export const DailyAnalyticsResponseSchema = z
  .strictObject({
    daily: z.array(DailyAnalyticsRowSchema),
  })
  .superRefine(({ daily }, ctx) => {
    for (let i = 1; i < daily.length; i++) {
      if (daily[i]!.date <= daily[i - 1]!.date) {
        ctx.addIssue({
          code: 'custom',
          path: ['daily', i, 'date'],
          message: 'Daily rows must be unique and chronological',
        });
      }
    }
  });

export const DepartmentAnalyticsRowSchema = AnalyticsCountBreakdownSchema.safeExtend({
  department: DepartmentSchema,
});

export const DepartmentAnalyticsResponseSchema = z
  .strictObject({
    departments: z.array(DepartmentAnalyticsRowSchema),
  })
  .superRefine(({ departments }, ctx) => {
    const seen = new Set<string>();

    departments.forEach((row, index) => {
      if (seen.has(row.department)) {
        ctx.addIssue({
          code: 'custom',
          path: ['departments', index, 'department'],
          message: 'Duplicate department',
        });
      }

      seen.add(row.department);
    });
  });

export const DivisionAnalyticsRowSchema = z
  .strictObject({
    department: DepartmentSchema,
    year: AcademicYearSchema,
    division: DivisionSchema,
    totalVisits: AnalyticsCountSchema,
    uniqueVisitors: AnalyticsCountSchema,
  })
  .superRefine((row, ctx) => {
    if (row.uniqueVisitors > row.totalVisits || (row.totalVisits > 0 && row.uniqueVisitors === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['uniqueVisitors'],
        message: 'Invalid unique visitor count',
      });
    }
  });

export const DivisionAnalyticsResponseSchema = z
  .strictObject({
    divisions: z.array(DivisionAnalyticsRowSchema),
  })
  .superRefine(({ divisions }, ctx) => {
    const seen = new Set<string>();

    divisions.forEach((row, index) => {
      const identity = JSON.stringify([row.department, row.year, row.division]);

      if (seen.has(identity)) {
        ctx.addIssue({
          code: 'custom',
          path: ['divisions', index, 'division'],
          message: 'Duplicate department-year-division combination',
        });
      }

      seen.add(identity);
    });
  });

export const HourlyAnalyticsRowSchema = AnalyticsCountBreakdownSchema.safeExtend({
  hour: AnalyticsHourSchema,
});

export const HourlyAnalyticsResponseSchema = z
  .strictObject({
    hours: z.array(HourlyAnalyticsRowSchema).length(24),
  })
  .superRefine(({ hours }, ctx) => {
    hours.forEach((row, index) => {
      if (row.hour !== index) {
        ctx.addIssue({
          code: 'custom',
          path: ['hours', index, 'hour'],
          message: 'Expected ordered hours from 0 to 23',
        });
      }
    });
  });

export const DurationAnalyticsResponseSchema = z
  .strictObject({
    totalVisits: AnalyticsCountSchema,
    entryOnlyVisits: AnalyticsCountSchema,
    completedVisits: AnalyticsCountSchema,
    openVisits: AnalyticsCountSchema,
    autoClosedVisits: AnalyticsCountSchema,
    averageDurationMinutes: NullableDurationMinutesSchema,
    minimumDurationMinutes: NullableDurationMinutesSchema,
    maximumDurationMinutes: NullableDurationMinutesSchema,
  })
  .superRefine((value, ctx) => {
    const classified =
      value.entryOnlyVisits + value.completedVisits + value.openVisits + value.autoClosedVisits;

    if (classified !== value.totalVisits) {
      ctx.addIssue({
        code: 'custom',
        path: ['totalVisits'],
        message: 'Duration classifications do not match total visits',
      });
    }

    const {
      averageDurationMinutes: average,
      minimumDurationMinutes: minimum,
      maximumDurationMinutes: maximum,
    } = value;

    if (value.completedVisits === 0) {
      if (average !== null || minimum !== null || maximum !== null) {
        ctx.addIssue({
          code: 'custom',
          message: 'Duration statistics must be null without completed visits',
        });
      }

      return;
    }

    if (average === null || minimum === null || maximum === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'Completed visits require duration statistics',
      });

      return;
    }

    if (minimum > average || average > maximum) {
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid duration statistic ordering',
      });
    }
  });

export const TopVisitorsLimitSchema = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-9][0-9]*$/)
      .transform(Number),
  ])
  .pipe(z.number().int().min(1).max(100))
  .default(10);

export const TopVisitorsQuerySchema = ReportingFiltersSchema.safeExtend({
  limit: TopVisitorsLimitSchema,
});

export const TopVisitorSchema = z.strictObject({
  xieId: XieIdSchema,
  fullName: z.string().trim().min(1).max(250),
  totalVisits: AnalyticsCountSchema.refine((count) => count > 0),
});

export const TopVisitorsResponseSchema = z
  .strictObject({
    visitors: z.array(TopVisitorSchema).max(100),
  })
  .superRefine(({ visitors }, ctx) => {
    const seen = new Set<string>();

    visitors.forEach((visitor, index) => {
      if (seen.has(visitor.xieId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['visitors', index, 'xieId'],
          message: 'Duplicate visitor',
        });
      }

      seen.add(visitor.xieId);

      if (index > 0 && visitor.totalVisits > visitors[index - 1]!.totalVisits) {
        ctx.addIssue({
          code: 'custom',
          path: ['visitors', index, 'totalVisits'],
          message: 'Visitors must be ordered by visit count',
        });
      }
    });
  });

export type AnalyticsQuery = z.infer<typeof AnalyticsQuerySchema>;

export type AnalyticsSummaryResponse = z.infer<typeof AnalyticsSummaryResponseSchema>;

export type DailyAnalyticsResponse = z.infer<typeof DailyAnalyticsResponseSchema>;

export type DepartmentAnalyticsResponse = z.infer<typeof DepartmentAnalyticsResponseSchema>;

export type DivisionAnalyticsResponse = z.infer<typeof DivisionAnalyticsResponseSchema>;

export type HourlyAnalyticsResponse = z.infer<typeof HourlyAnalyticsResponseSchema>;

export type DurationAnalyticsResponse = z.infer<typeof DurationAnalyticsResponseSchema>;

export type TopVisitorsQuery = z.infer<typeof TopVisitorsQuerySchema>;

export type TopVisitorsResponse = z.infer<typeof TopVisitorsResponseSchema>;

export const DURATION_BUCKETS = [
  'under_15',
  '15_to_30',
  '30_to_60',
  '60_to_120',
  '120_to_240',
  '240_plus',
] as const;

export const DurationBucketSchema = z.enum(DURATION_BUCKETS);

export type DurationBucket = z.infer<typeof DurationBucketSchema>;

export function getDurationBucket(durationMinutes: number): DurationBucket {
  if (!Number.isFinite(durationMinutes) || durationMinutes < 0) {
    throw new RangeError('Duration must be a finite nonnegative number');
  }

  if (durationMinutes < 15) return 'under_15';
  if (durationMinutes < 30) return '15_to_30';
  if (durationMinutes < 60) return '30_to_60';
  if (durationMinutes < 120) return '60_to_120';
  if (durationMinutes < 240) return '120_to_240';

  return '240_plus';
}

export const DurationDistributionRowSchema = z.strictObject({
  bucket: DurationBucketSchema,
  visitCount: AnalyticsCountSchema,
});

export const DurationDistributionResponseSchema = DurationAnalyticsResponseSchema.safeExtend({
  distribution: z.array(DurationDistributionRowSchema).length(DURATION_BUCKETS.length),
}).superRefine((response, ctx) => {
  for (const [index, expectedBucket] of DURATION_BUCKETS.entries()) {
    const row = response.distribution[index];

    if (row && row.bucket !== expectedBucket) {
      ctx.addIssue({
        code: 'custom',
        path: ['distribution', index, 'bucket'],
        message: `Expected duration bucket ${expectedBucket}`,
      });
    }
  }

  const validCounts =
    AnalyticsCountSchema.safeParse(response.completedVisits).success &&
    response.distribution.every((row) => AnalyticsCountSchema.safeParse(row.visitCount).success);

  if (validCounts) {
    const distributedVisits = response.distribution.reduce(
      (total, row) => total + BigInt(row.visitCount),
      0n,
    );

    if (distributedVisits !== BigInt(response.completedVisits)) {
      ctx.addIssue({
        code: 'custom',
        path: ['distribution'],
        message: 'Duration distribution must equal completed visits',
      });
    }
  }

  const minimum = DurationMinutesSchema.safeParse(response.minimumDurationMinutes);

  const maximum = DurationMinutesSchema.safeParse(response.maximumDurationMinutes);

  if (validCounts && minimum.success && maximum.success) {
    const minimumBucket = getDurationBucket(minimum.data);

    const maximumBucket = getDurationBucket(maximum.data);

    const occupiedBuckets = response.distribution.filter((row) => row.visitCount > 0);

    if (occupiedBuckets[0]?.bucket !== minimumBucket) {
      ctx.addIssue({
        code: 'custom',
        path: ['minimumDurationMinutes'],
        message: 'Minimum duration must match the first occupied bucket',
      });
    }

    if (occupiedBuckets.at(-1)?.bucket !== maximumBucket) {
      ctx.addIssue({
        code: 'custom',
        path: ['maximumDurationMinutes'],
        message: 'Maximum duration must match the last occupied bucket',
      });
    }
  }
});

export type DurationDistributionRow = z.infer<typeof DurationDistributionRowSchema>;

export type DurationDistributionResponse = z.infer<typeof DurationDistributionResponseSchema>;

export const AnalyticsSummaryExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: AnalyticsSummaryResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    validatePersonTypeCounts(query, response, ['response'], ctx);

    if (query.mode === 'entry_only' && response.averageDurationMinutes !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['response', 'averageDurationMinutes'],
        message: 'Average duration must be null for entry-only analytics',
      });
    }
  });

export const DailyAnalyticsExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: DailyAnalyticsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    for (const [index, row] of response.daily.entries()) {
      const path = ['response', 'daily', index];

      validateReportingDate(query, row.date, [...path, 'date'], ctx);

      validatePersonTypeCounts(query, row, path, ctx);
    }
  });

export const DepartmentAnalyticsExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: DepartmentAnalyticsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    for (const [index, row] of response.departments.entries()) {
      const path = ['response', 'departments', index];

      validateDepartmentFilter(query, row.department, [...path, 'department'], ctx);

      validatePersonTypeCounts(query, row, path, ctx);
    }
  });

export const DivisionAnalyticsExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: DivisionAnalyticsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    for (const [index, row] of response.divisions.entries()) {
      validateDivisionFilters(query, row, ['response', 'divisions', index], ctx);
    }
  });

export const HourlyAnalyticsExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: HourlyAnalyticsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    for (const [index, row] of response.hours.entries()) {
      validatePersonTypeCounts(query, row, ['response', 'hours', index], ctx);
    }
  });

export const DurationAnalyticsExchangeSchema = z
  .strictObject({
    query: AnalyticsQuerySchema,
    response: DurationAnalyticsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    validateDurationMode(query, response, ['response'], ctx);
  });

export const DurationDistributionExchangeSchema = DurationAnalyticsExchangeSchema.safeExtend({
  response: DurationDistributionResponseSchema,
});

export const TopVisitorsExchangeSchema = z
  .strictObject({
    query: TopVisitorsQuerySchema,
    response: TopVisitorsResponseSchema,
  })
  .superRefine(({ query, response }, ctx) => {
    validatePageLimit(query.limit, response.visitors.length, 'visitors', ctx);
  });

export type AnalyticsSummaryExchange = z.infer<typeof AnalyticsSummaryExchangeSchema>;

export type DailyAnalyticsExchange = z.infer<typeof DailyAnalyticsExchangeSchema>;

export type DepartmentAnalyticsExchange = z.infer<typeof DepartmentAnalyticsExchangeSchema>;

export type DivisionAnalyticsExchange = z.infer<typeof DivisionAnalyticsExchangeSchema>;

export type HourlyAnalyticsExchange = z.infer<typeof HourlyAnalyticsExchangeSchema>;

export type DurationAnalyticsExchange = z.infer<typeof DurationAnalyticsExchangeSchema>;

export type DurationDistributionExchange = z.infer<typeof DurationDistributionExchangeSchema>;

export type TopVisitorsExchange = z.infer<typeof TopVisitorsExchangeSchema>;
```

### Source: `settings/contracts.ts`

```ts
import { z } from 'zod';

import { ClockTimeSchema } from '../common/dates.js';
import { AttendanceModeSchema, DuplicateWindowSecondsSchema } from '../common/domain.js';

export const LibrarySettingsSchema = z.strictObject({
  scanMode: AttendanceModeSchema,
  duplicateWindowEntryOnlySeconds: DuplicateWindowSecondsSchema,
  duplicateWindowEntryExitSeconds: DuplicateWindowSecondsSchema,
  closeTime: ClockTimeSchema,
});

export type LibrarySettings = z.infer<typeof LibrarySettingsSchema>;

export const KioskSettingsSchema = LibrarySettingsSchema;

export type KioskSettings = z.infer<typeof KioskSettingsSchema>;

export const SettingsResponseSchema = LibrarySettingsSchema;

export const UpdateSettingsRequestSchema = LibrarySettingsSchema;

export const UpdateSettingsResponseSchema = LibrarySettingsSchema;

export type SettingsResponse = z.infer<typeof SettingsResponseSchema>;

export type UpdateSettingsRequest = z.infer<typeof UpdateSettingsRequestSchema>;

export type UpdateSettingsResponse = z.infer<typeof UpdateSettingsResponseSchema>;

export const UpdateSettingsExchangeSchema = z
  .strictObject({
    request: UpdateSettingsRequestSchema,
    response: UpdateSettingsResponseSchema,
  })
  .superRefine(({ request, response }, ctx) => {
    const fields = [
      'scanMode',
      'duplicateWindowEntryOnlySeconds',
      'duplicateWindowEntryExitSeconds',
      'closeTime',
    ] as const;

    for (const field of fields) {
      if (request[field] !== response[field]) {
        ctx.addIssue({
          code: 'custom',
          path: ['response', field],
          message: `Updated settings do not match the requested ${field}`,
        });
      }
    }
  });

export type UpdateSettingsExchange = z.infer<typeof UpdateSettingsExchangeSchema>;
```

### Source: `kiosk/contracts.ts`

```ts
import { z } from 'zod';

import { UtcTimestampSchema } from '../common/dates.js';
import { DepartmentSchema } from '../common/domain.js';
import { PersonIdentifierSchema, RequestIdSchema } from '../common/identifiers.js';
import { compareUtcTimestamps } from '../common/timestamp-comparison.js';

/**
 * Compatibility representation used by the existing kiosk contract.
 *
 * Operational settings and attendance records use AttendanceModeSchema.
 */
export const KioskModeSchema = z.enum(['ENTRY_ONLY', 'ENTRY_EXIT']);

export type KioskMode = z.infer<typeof KioskModeSchema>;

/**
 * Business outcomes returned after a kiosk scan is processed.
 */
export const KioskScanOutcomeSchema = z.enum([
  'WELCOME',
  'GOODBYE',
  'INVALID_ID',
  'INACTIVE_ID',
  'ALREADY_LOGGED',
]);

export type KioskScanOutcome = z.infer<typeof KioskScanOutcomeSchema>;

/**
 * Attendance-changing actions.
 */
export const KioskAttendanceActionSchema = z.enum(['ENTRY', 'EXIT']);

export type KioskAttendanceAction = z.infer<typeof KioskAttendanceActionSchema>;

/**
 * The original scan identity and payload.
 *
 * Device identity must come from authenticated server context,
 * never from this request.
 */
export const KioskScanRequestSchema = z.strictObject({
  scanId: RequestIdSchema,
  barcode: PersonIdentifierSchema,
  scannedAt: UtcTimestampSchema,
});

export type KioskScanRequest = z.infer<typeof KioskScanRequestSchema>;

/**
 * Minimal person information permitted on the kiosk display.
 */
export const KioskDisplayPersonSchema = z.strictObject({
  firstName: z.string().trim().min(1).max(250),
  department: DepartmentSchema,
});

export type KioskDisplayPerson = z.infer<typeof KioskDisplayPersonSchema>;

const KioskWelcomeResponseSchema = z.strictObject({
  outcome: z.literal('WELCOME'),
  attendanceAction: z.literal('ENTRY'),
  person: KioskDisplayPersonSchema,
  scannedAt: UtcTimestampSchema,
});

const KioskGoodbyeResponseSchema = z.strictObject({
  outcome: z.literal('GOODBYE'),
  attendanceAction: z.literal('EXIT'),
  person: KioskDisplayPersonSchema,
  scannedAt: UtcTimestampSchema,
});

const KioskInvalidIdResponseSchema = z.strictObject({
  outcome: z.literal('INVALID_ID'),
  scannedAt: UtcTimestampSchema,
});

const KioskInactiveIdResponseSchema = z.strictObject({
  outcome: z.literal('INACTIVE_ID'),
  scannedAt: UtcTimestampSchema,
});

const KioskAlreadyLoggedResponseSchema = z.strictObject({
  outcome: z.literal('ALREADY_LOGGED'),
  person: KioskDisplayPersonSchema,
  scannedAt: UtcTimestampSchema,
});

/**
 * Strict outcome-specific response contract.
 *
 * Invalid and inactive identifiers must not disclose person details.
 * Only successful attendance-changing outcomes contain an action.
 */
export const KioskScanResponseSchema = z.discriminatedUnion('outcome', [
  KioskWelcomeResponseSchema,
  KioskGoodbyeResponseSchema,
  KioskInvalidIdResponseSchema,
  KioskInactiveIdResponseSchema,
  KioskAlreadyLoggedResponseSchema,
]);

export type KioskScanResponse = z.infer<typeof KioskScanResponseSchema>;

/**
 * Validates contextual consistency between a scan and its response.
 *
 * The response timestamp represents the original scan instant,
 * including during offline synchronization and idempotent replay.
 */
export const KioskScanExchangeSchema = z
  .strictObject({
    request: KioskScanRequestSchema,
    response: KioskScanResponseSchema,
  })
  .superRefine(({ request, response }, ctx) => {
    const comparison = compareUtcTimestamps(request.scannedAt, response.scannedAt);

    if (comparison !== null && comparison !== 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['response', 'scannedAt'],
        message: 'Response scan timestamp must match the original scan instant',
      });
    }
  });

export type KioskScanExchange = z.infer<typeof KioskScanExchangeSchema>;
```

### Source: `kiosk/device-contracts.ts`

```ts
import { z } from 'zod';

import { UtcTimestampSchema } from '../common/dates.js';
import { UuidSchema } from '../common/identifiers.js';
import { compareUtcTimestamps } from '../common/timestamp-comparison.js';

export const KioskDeviceIdSchema = UuidSchema;

export type KioskDeviceId = z.infer<typeof KioskDeviceIdSchema>;

export const KioskDeviceNameSchema = z
  .string()
  .trim()
  .superRefine((name, ctx) => {
    const length = Array.from(name).length;

    if (length < 1 || length > 128) {
      ctx.addIssue({
        code: 'custom',
        message: 'Device name must contain between 1 and 128 characters',
      });
    }

    if (name.includes('\u0000')) {
      ctx.addIssue({
        code: 'custom',
        message: 'Device name must not contain NUL characters',
      });
    }

    if (/[\uD800-\uDFFF]/u.test(name)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Device name must contain valid Unicode characters',
      });
    }
  });

export type KioskDeviceName = z.infer<typeof KioskDeviceNameSchema>;

export const KioskDeviceTokenSchema = z
  .string()
  .length(43)
  .regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/, {
    message: 'Expected a canonical 32-byte Base64URL device credential',
  });

export type KioskDeviceToken = z.infer<typeof KioskDeviceTokenSchema>;

export const KioskDeviceIdentitySchema = z.strictObject({
  deviceId: KioskDeviceIdSchema,
  deviceName: KioskDeviceNameSchema,
});

export type KioskDeviceIdentity = z.infer<typeof KioskDeviceIdentitySchema>;

export const KioskDeviceMeResponseSchema = z.strictObject({
  device: KioskDeviceIdentitySchema,
});

export type KioskDeviceMeResponse = z.infer<typeof KioskDeviceMeResponseSchema>;

export const KioskDeviceProfileSchema = KioskDeviceIdentitySchema.safeExtend({
  isActive: z.boolean(),
  lastSeen: UtcTimestampSchema.nullable(),
  createdAt: UtcTimestampSchema,
}).superRefine((device, ctx) => {
  if (device.lastSeen !== null && compareUtcTimestamps(device.lastSeen, device.createdAt) === -1) {
    ctx.addIssue({
      code: 'custom',
      path: ['lastSeen'],
      message: 'Device last-seen timestamp must not precede creation',
    });
  }
});

export type KioskDeviceProfile = z.infer<typeof KioskDeviceProfileSchema>;
```

### Source: `index.ts`

```ts
import { z } from 'zod';

export const APP_NAME = 'XIE Library Attendance System';

export const APP_VERSION = '0.1.0';

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string().min(1),
  timestamp: z.iso.datetime(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export { STAFF_ROLES, StaffRoleSchema, TOTP_REQUIRED_ROLES, requiresTotp } from './auth/roles.js';

export type { StaffRole } from './auth/roles.js';

export * from './auth/contracts.js';

export * from './common/identifiers.js';
export * from './common/dates.js';
export * from './common/domain.js';

export * from './common/errors.js';
export * from './common/pagination.js';
export * from './common/filters.js';

export * from './people/contracts.js';
export * from './attendance/contracts.js';

export * from './analytics/common.js';
export * from './analytics/contracts.js';

export * from './settings/contracts.js';

export * from './kiosk/contracts.js';

export * from './kiosk/device-contracts.js';

export { compareUtcTimestamps } from './common/timestamp-comparison.js';
```

## Related documentation

- [Security architecture](../security.md)
- [Contribution policy](../../CONTRIBUTING.md)
- [Project README](../../README.md)

## PR #19 independent review clarifications

The following clarifications record the agreed resolutions from the
independent review of the shared API contracts. They supplement the
original contract reference without changing existing request or
response schemas.

### Public timestamp comparison utility

The precision-aware timestamp comparator is available through the
canonical package root.

```typescript
import { compareUtcTimestamps } from '@xie-library/shared';
```

Its signature is:

```typescript
function compareUtcTimestamps(left: unknown, right: unknown): -1 | 0 | 1 | null;
```

The function validates both operands using the existing UTC timestamp
contract and returns:

- -1 when the left timestamp precedes the right timestamp.
- 0 when both timestamps represent the same instant.
- 1 when the left timestamp follows the right timestamp.
- null when either operand is invalid.

The public export references the existing canonical implementation.
It does not introduce a second comparator or change timestamp validation.

Variable fractional precision remains supported. Equivalent fractional
representations compare equally, and sub-millisecond distinctions are
preserved without conversion to JavaScript Date values.

Consumers must use the canonical package root rather than unsupported
deep imports or duplicate timestamp comparison implementations.

### Chronological ordering and retry preservation

Consumers that order accepted UTC timestamps must use chronological
comparison rather than raw string ordering.

Persisted timestamps must be validated before sorting, including when
the collection contains only one record.

Consumers must explicitly handle invalid comparison results. A null
result must not be silently interpreted as equality.

Equivalent instants require a deterministic secondary ordering mechanism
when the application depends on consistent processing order.

Deterministic secondary ordering does not independently establish
first-in-first-out insertion semantics. The production kiosk queue
ordering policy must be established and verified during kiosk integration.

Queue ordering must preserve the original scanId, barcode, and
scannedAt values. Timestamp normalization or identifier regeneration
must not alter the original retry payload.

The comparator does not establish database storage precision, clock
accuracy, timestamp authenticity, or authorization.

Consumers remain responsible for appropriate input-size and resource
boundaries. Database timestamp precision compatibility requires separate
runtime verification.

### Analytics summary duration responsibility

AnalyticsSummaryResponseSchema retains its existing response structure.
The summary response does not expose a completed visit count.

Consequently, the standalone summary schema cannot independently verify
that the reported average duration was calculated exclusively from
eligible completed visits.

The backend aggregation layer must:

- Include only eligible completed entry-exit visits in duration
  calculations.
- Exclude entry-only, open, and automatically closed visits.
- Return null for averageDurationMinutes when no eligible completed
  visits exist, even when totalVisits is greater than zero.
- Verify these rules using backend aggregation and integration tests.

The existing summary exchange rejects non-null average durations for an
explicit entry-only reporting filter.

The dedicated duration analytics contract continues to expose completed
visit counts and enforce the corresponding observable duration
invariants.

Dashboard and reporting consumers must preserve nullable duration
semantics. An unavailable average must not be silently converted to zero.

### Hourly analytics reporting timezone

Hourly analytics buckets represent local hours in the Asia/Kolkata
reporting timezone, not UTC hours.

The hour values range from 0 through 23.

The backend must apply the reporting timezone consistently when
aggregating visits into hourly buckets and determining reporting dates.

For example, 2026-12-12T18:30:00Z belongs to hour 0 on the
local reporting date 2026-12-13.

The hourly response schema validates the observable bucket structure.
Correct timezone conversion and aggregation remain backend
responsibilities requiring integration verification.

### People search minimum query length

The existing people search contract intentionally requires a search
query containing at least two characters after trimming.

Consumers must respect this minimum and the existing maximum query
length rather than introducing incompatible local validation rules.

The two-character minimum is the current contract decision. Its
operational performance and usability remain subject to runtime
verification and stakeholder feedback.

### Verification boundary

These review clarifications do not establish that production kiosk
queue ordering, database timestamp storage, or backend analytics
aggregation has been implemented or verified.

The original verification baseline remains historical evidence.
Post-review verification results must be recorded separately after
the correction regression checks are completed.
