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
