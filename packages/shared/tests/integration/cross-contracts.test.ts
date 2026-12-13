import { describe, expect, it } from 'vitest';

import {
  PeopleSearchExchangeSchema,
  PersonProfileExchangeSchema,
  VisitsExchangeSchema,
  PersonVisitsExchangeSchema,
  AnalyticsSummaryExchangeSchema,
  DailyAnalyticsExchangeSchema,
  DepartmentAnalyticsExchangeSchema,
  DivisionAnalyticsExchangeSchema,
  HourlyAnalyticsExchangeSchema,
  DurationAnalyticsExchangeSchema,
  DurationDistributionExchangeSchema,
  TopVisitorsExchangeSchema,
  LibrarySettingsSchema,
  KioskSettingsSchema,
  UpdateSettingsExchangeSchema,
  KioskModeSchema,
  KioskScanRequestSchema,
  KioskScanResponseSchema,
  KioskScanExchangeSchema,
  KioskDeviceIdentitySchema,
  KioskDeviceMeResponseSchema,
  KioskDeviceProfileSchema,
  KioskDeviceTokenSchema,
  AuthMeResponseSchema,
  ManualEntryRequestSchema,
  ManualEntryResponseSchema,
  VisitRecordSchema,
  DURATION_BUCKETS,
  getDurationBucket,
  getReportingDate,
  inclusiveCalendarDays,
} from '../../src/index.js';

import type { PersonSummary, VisitRecord, ReportingFilters } from '../../src/index.js';

const department = 'Computer Engineering';

const range = {
  from: '2026-12-12',
  to: '2026-12-12',
};

const studentOne = {
  xieId: 'XIE0001',
  fullName: 'Synthetic Student One',
  personType: 'student',
  department,
  year: 2,
  division: 'A',
  isActive: true,
} satisfies PersonSummary;

const studentTwo = {
  ...studentOne,
  xieId: 'XIE0002',
  fullName: 'Synthetic Student Two',
  year: 3,
  division: 'B',
} satisfies PersonSummary;

const faculty = {
  xieId: 'FAC0001',
  fullName: 'Synthetic Faculty',
  personType: 'faculty',
  department,
  year: null,
  division: null,
  isActive: true,
} satisfies PersonSummary;

const people: PersonSummary[] = [studentOne, studentTwo, faculty];

const visits: VisitRecord[] = [
  {
    id: '9007199254740993',
    xieId: studentOne.xieId,
    fullName: studentOne.fullName,
    personType: 'student',
    department,
    year: 2,
    division: 'A',
    entryAt: '2026-12-12T04:30:00.000Z',
    exitAt: '2026-12-12T05:00:00.000Z',
    source: 'scan',
    mode: 'entry_exit',
    autoClosed: false,
  },
  {
    id: '9007199254740994',
    xieId: studentOne.xieId,
    fullName: studentOne.fullName,
    personType: 'student',
    department,
    year: 2,
    division: 'A',
    entryAt: '2026-12-12T06:30:00.000Z',
    exitAt: null,
    source: 'manual',
    mode: 'entry_only',
    autoClosed: false,
  },
  {
    id: '9007199254740995',
    xieId: studentTwo.xieId,
    fullName: studentTwo.fullName,
    personType: 'student',
    department,
    year: 3,
    division: 'B',
    entryAt: '2026-12-12T07:30:00.000Z',
    exitAt: '2026-12-12T09:00:00.000Z',
    source: 'scan',
    mode: 'entry_exit',
    autoClosed: false,
  },
  {
    id: '9007199254740996',
    xieId: faculty.xieId,
    fullName: faculty.fullName,
    personType: 'faculty',
    department,
    year: null,
    division: null,
    entryAt: '2026-12-12T08:30:00.000Z',
    exitAt: null,
    source: 'scan',
    mode: 'entry_exit',
    autoClosed: true,
  },
];

function countVisits(records: readonly VisitRecord[]) {
  return {
    totalVisits: records.length,
    uniqueVisitors: new Set(records.map((visit) => visit.xieId)).size,
    studentVisits: records.filter((visit) => visit.personType === 'student').length,
    facultyVisits: records.filter((visit) => visit.personType === 'faculty').length,
  };
}

function durationMinutes(records: readonly VisitRecord[]) {
  return records.flatMap((visit) =>
    visit.mode === 'entry_exit' && !visit.autoClosed && visit.exitAt !== null
      ? [(Date.parse(visit.exitAt) - Date.parse(visit.entryAt)) / 60_000]
      : [],
  );
}

function durationReport(records: readonly VisitRecord[]) {
  const durations = durationMinutes(records);

  return {
    totalVisits: records.length,
    entryOnlyVisits: records.filter((visit) => visit.mode === 'entry_only').length,
    completedVisits: durations.length,
    openVisits: records.filter(
      (visit) => visit.mode === 'entry_exit' && visit.exitAt === null && !visit.autoClosed,
    ).length,
    autoClosedVisits: records.filter((visit) => visit.autoClosed).length,
    averageDurationMinutes:
      durations.length === 0
        ? null
        : durations.reduce((sum, value) => sum + value, 0) / durations.length,
    minimumDurationMinutes: durations.length === 0 ? null : Math.min(...durations),
    maximumDurationMinutes: durations.length === 0 ? null : Math.max(...durations),
  };
}

function distributionReport(records: readonly VisitRecord[]) {
  const durations = durationMinutes(records);

  return {
    ...durationReport(records),
    distribution: DURATION_BUCKETS.map((bucket) => ({
      bucket,
      visitCount: durations.filter((value) => getDurationBucket(value) === bucket).length,
    })),
  };
}

function summaryReport(records: readonly VisitRecord[]) {
  return {
    ...countVisits(records),
    averageDurationMinutes: durationReport(records).averageDurationMinutes,
  };
}

function reportingExchange(response: unknown, filters: Partial<ReportingFilters> = {}) {
  return {
    query: { ...range, ...filters },
    response,
  };
}

describe('Public people-to-attendance workflow', () => {
  it('validates and normalizes a people search', () => {
    const parsed = PeopleSearchExchangeSchema.parse({
      query: { q: ' Synthetic ', limit: '10' },
      response: { people, nextCursor: null },
    });

    expect(parsed.query.q).toBe('Synthetic');
    expect(parsed.query.limit).toBe(10);
    expect(parsed.response.people).toHaveLength(3);
  });

  it('resolves a search result into a person profile', () => {
    const search = PeopleSearchExchangeSchema.parse({
      query: { q: 'Synthetic' },
      response: { people, nextCursor: null },
    });

    const person = search.response.people[0]!;

    const profile = PersonProfileExchangeSchema.parse({
      params: { xieId: ` ${person.xieId} ` },
      response: {
        person: { ...person, designation: null },
      },
    });

    expect(profile.params.xieId).toBe(person.xieId);
    expect(profile.response.person.xieId).toBe(person.xieId);
  });

  it('resolves a person profile into attendance history', () => {
    const profile = PersonProfileExchangeSchema.parse({
      params: { xieId: studentOne.xieId },
      response: {
        person: { ...studentOne, designation: null },
      },
    });

    const records = visits.filter((visit) => visit.xieId === profile.params.xieId);

    const attendance = PersonVisitsExchangeSchema.parse({
      params: profile.params,
      query: range,
      response: {
        visits: records,
        nextCursor: null,
      },
    });

    expect(attendance.response.visits).toHaveLength(2);

    expect(attendance.response.visits.every((visit) => visit.xieId === profile.params.xieId)).toBe(
      true,
    );
  });

  it('rejects attendance belonging to another search result', () => {
    expect(
      PersonVisitsExchangeSchema.safeParse({
        params: { xieId: studentOne.xieId },
        query: range,
        response: {
          visits: [visits[2]!],
          nextCursor: null,
        },
      }).success,
    ).toBe(false);
  });

  it('accepts general attendance spanning all people', () => {
    const parsed = VisitsExchangeSchema.parse({
      query: range,
      response: { visits, nextCursor: null },
    });

    expect(parsed.response.visits).toHaveLength(4);
    expect(parsed.query.limit).toBe(50);
  });

  it('preserves large visit identifiers without numeric conversion', () => {
    const parsed = VisitsExchangeSchema.parse({
      query: range,
      response: { visits, nextCursor: null },
    });

    expect(parsed.response.visits[0]?.id).toBe('9007199254740993');

    expect(typeof parsed.response.visits[0]?.id).toBe('string');
  });

  it('preserves historical attendance after profile changes', () => {
    const profile = PersonProfileExchangeSchema.parse({
      params: { xieId: studentOne.xieId },
      response: {
        person: {
          ...studentOne,
          year: 3,
          division: 'B',
          designation: null,
        },
      },
    });

    const parsed = PersonVisitsExchangeSchema.parse({
      params: profile.params,
      query: range,
      response: {
        visits: [visits[0]!],
        nextCursor: null,
      },
    });

    expect(profile.response.person.year).toBe(3);
    expect(parsed.response.visits[0]?.year).toBe(2);
  });
});

describe('Public manual attendance workflow', () => {
  it('validates a manual request and its attendance result', () => {
    const request = ManualEntryRequestSchema.parse({
      requestId: '123e4567-e89b-42d3-a456-426614174000',
      identifier: ' XIE0001 ',
    });

    const response = ManualEntryResponseSchema.parse({
      visit: visits[1]!,
    });

    expect(request.identifier).toBe('XIE0001');
    expect(response.visit.source).toBe('manual');
    expect(response.visit.exitAt).toBeNull();
  });

  it('accepts a manual result in general attendance', () => {
    const manual = ManualEntryResponseSchema.parse({
      visit: visits[1]!,
    });

    expect(
      VisitsExchangeSchema.safeParse({
        query: range,
        response: {
          visits: [manual.visit],
          nextCursor: null,
        },
      }).success,
    ).toBe(true);
  });

  it('rejects a scanned visit as a manual entry result', () => {
    expect(
      ManualEntryResponseSchema.safeParse({
        visit: visits[0]!,
      }).success,
    ).toBe(false);
  });
});

describe('Public reporting date integration', () => {
  it('assigns all snapshot visits to the reporting date', () => {
    for (const visit of visits) {
      expect(getReportingDate(visit.entryAt)).toBe(range.from);
    }
  });

  it('includes the reporting range boundaries', () => {
    expect(inclusiveCalendarDays(range.from, range.to)).toBe(1);
  });

  it('uses the same reporting date in attendance and analytics', () => {
    const visit = VisitRecordSchema.parse({
      ...visits[0]!,
      entryAt: '2026-12-11T18:30:00.000Z',
      exitAt: '2026-12-11T19:00:00.000Z',
    });

    const date = getReportingDate(visit.entryAt);

    expect(date).toBe('2026-12-12');

    expect(
      VisitsExchangeSchema.safeParse({
        query: range,
        response: {
          visits: [visit],
          nextCursor: null,
        },
      }).success,
    ).toBe(true);

    expect(
      DailyAnalyticsExchangeSchema.safeParse(
        reportingExchange({
          daily: [{ ...countVisits([visit]), date }],
        }),
      ).success,
    ).toBe(true);
  });
});

describe('Public attendance-to-analytics snapshot', () => {
  it('validates summary analytics', () => {
    const parsed = AnalyticsSummaryExchangeSchema.parse(reportingExchange(summaryReport(visits)));

    expect(parsed.response).toEqual({
      totalVisits: 4,
      uniqueVisitors: 3,
      studentVisits: 3,
      facultyVisits: 1,
      averageDurationMinutes: 60,
    });
  });

  it('validates daily analytics', () => {
    const parsed = DailyAnalyticsExchangeSchema.parse(
      reportingExchange({
        daily: [
          {
            ...countVisits(visits),
            date: range.from,
          },
        ],
      }),
    );

    expect(parsed.response.daily[0]?.totalVisits).toBe(4);
  });

  it('validates department analytics', () => {
    const parsed = DepartmentAnalyticsExchangeSchema.parse(
      reportingExchange(
        {
          departments: [{ ...countVisits(visits), department }],
        },
        { department },
      ),
    );

    expect(parsed.response.departments[0]?.totalVisits).toBe(4);
  });

  it('validates division analytics using student snapshots', () => {
    const parsed = DivisionAnalyticsExchangeSchema.parse(
      reportingExchange({
        divisions: [
          {
            department,
            year: 2,
            division: 'A',
            totalVisits: 2,
            uniqueVisitors: 1,
          },
          {
            department,
            year: 3,
            division: 'B',
            totalVisits: 1,
            uniqueVisitors: 1,
          },
        ],
      }),
    );

    expect(parsed.response.divisions.reduce((sum, row) => sum + row.totalVisits, 0)).toBe(3);
  });

  it('validates hourly analytics in the reporting timezone', () => {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hourCycle: 'h23',
    });

    const hours = Array.from({ length: 24 }, (_, hour) => ({
      ...countVisits(
        visits.filter((visit) => Number(formatter.format(new Date(visit.entryAt))) === hour),
      ),
      hour,
    }));

    const parsed = HourlyAnalyticsExchangeSchema.parse(reportingExchange({ hours }));

    expect(parsed.response.hours[10]?.totalVisits).toBe(1);
    expect(parsed.response.hours[12]?.totalVisits).toBe(1);
    expect(parsed.response.hours[13]?.totalVisits).toBe(1);
    expect(parsed.response.hours[14]?.totalVisits).toBe(1);

    expect(parsed.response.hours.reduce((sum, row) => sum + row.totalVisits, 0)).toBe(4);
  });

  it('validates duration classifications and statistics', () => {
    const parsed = DurationAnalyticsExchangeSchema.parse(reportingExchange(durationReport(visits)));

    expect(parsed.response).toEqual({
      totalVisits: 4,
      entryOnlyVisits: 1,
      completedVisits: 2,
      openVisits: 0,
      autoClosedVisits: 1,
      averageDurationMinutes: 60,
      minimumDurationMinutes: 30,
      maximumDurationMinutes: 90,
    });
  });

  it('validates duration distribution boundaries', () => {
    const parsed = DurationDistributionExchangeSchema.parse(
      reportingExchange(distributionReport(visits)),
    );

    expect(parsed.response.distribution.map((row) => row.visitCount)).toEqual([0, 0, 1, 1, 0, 0]);
  });

  it('validates top visitors against snapshot identities', () => {
    const parsed = TopVisitorsExchangeSchema.parse({
      query: { ...range, limit: 3 },
      response: {
        visitors: people.map((person) => ({
          xieId: person.xieId,
          fullName: person.fullName,
          totalVisits: visits.filter((visit) => visit.xieId === person.xieId).length,
        })),
      },
    });

    expect(parsed.response.visitors[0]?.xieId).toBe(studentOne.xieId);

    expect(parsed.response.visitors[0]?.totalVisits).toBe(2);
  });
});

describe('Cross-contract reporting filter consistency', () => {
  it.each([
    { personType: 'student' as const, expected: 3 },
    { personType: 'faculty' as const, expected: 1 },
  ])('preserves $personType filtering', ({ personType, expected }) => {
    const records = visits.filter((visit) => visit.personType === personType);

    const attendance = VisitsExchangeSchema.parse({
      query: { ...range, personType },
      response: { visits: records, nextCursor: null },
    });

    const analytics = AnalyticsSummaryExchangeSchema.parse(
      reportingExchange(summaryReport(attendance.response.visits), { personType }),
    );

    expect(attendance.response.visits).toHaveLength(expected);
    expect(analytics.response.totalVisits).toBe(expected);
  });

  it('preserves academic-year normalization across contracts', () => {
    const records = visits.filter((visit) => visit.year === 2);

    const attendance = VisitsExchangeSchema.parse({
      query: { ...range, year: '2' },
      response: { visits: records, nextCursor: null },
    });

    const analytics = AnalyticsSummaryExchangeSchema.parse({
      query: { ...range, year: '2' },
      response: summaryReport(attendance.response.visits),
    });

    expect(attendance.query.year).toBe(2);
    expect(analytics.query.year).toBe(2);
    expect(analytics.response.totalVisits).toBe(2);
    expect(analytics.response.facultyVisits).toBe(0);
  });

  it.each([
    { mode: 'entry_only' as const, expected: 1 },
    { mode: 'entry_exit' as const, expected: 3 },
  ])('preserves $mode filtering', ({ mode, expected }) => {
    const records = visits.filter((visit) => visit.mode === mode);

    const attendance = VisitsExchangeSchema.parse({
      query: { ...range, mode },
      response: { visits: records, nextCursor: null },
    });

    const summary = AnalyticsSummaryExchangeSchema.parse(
      reportingExchange(summaryReport(attendance.response.visits), { mode }),
    );

    const duration = DurationDistributionExchangeSchema.parse(
      reportingExchange(distributionReport(attendance.response.visits), { mode }),
    );

    expect(summary.response.totalVisits).toBe(expected);
    expect(duration.response.totalVisits).toBe(expected);

    if (mode === 'entry_only') {
      expect(summary.response.averageDurationMinutes).toBeNull();
      expect(duration.response.completedVisits).toBe(0);
    }
  });

  it('rejects unfiltered attendance under a student filter', () => {
    expect(
      VisitsExchangeSchema.safeParse({
        query: { ...range, personType: 'student' },
        response: { visits, nextCursor: null },
      }).success,
    ).toBe(false);
  });

  it('rejects unfiltered analytics under a student filter', () => {
    expect(
      AnalyticsSummaryExchangeSchema.safeParse(
        reportingExchange(summaryReport(visits), { personType: 'student' }),
      ).success,
    ).toBe(false);
  });

  it('rejects unfiltered duration under entry-only mode', () => {
    expect(
      DurationDistributionExchangeSchema.safeParse(
        reportingExchange(distributionReport(visits), { mode: 'entry_only' }),
      ).success,
    ).toBe(false);
  });

  it('preserves the original snapshot during parsing', () => {
    const original = structuredClone(visits);

    VisitsExchangeSchema.parse({
      query: range,
      response: { visits, nextCursor: null },
    });

    DurationDistributionExchangeSchema.parse(reportingExchange(distributionReport(visits)));

    expect(visits).toEqual(original);
  });
});

describe('Public settings-to-kiosk workflow', () => {
  const settings = {
    scanMode: 'entry_only',
    duplicateWindowEntryOnlySeconds: 600,
    duplicateWindowEntryExitSeconds: 60,
    closeTime: '16:30',
  } as const;

  it('shares the same operational settings contract', () => {
    const library = LibrarySettingsSchema.parse(settings);
    const kiosk = KioskSettingsSchema.parse(library);

    expect(kiosk).toEqual(library);
    expect(KioskSettingsSchema).toBe(LibrarySettingsSchema);
  });

  it('validates a settings update before kiosk consumption', () => {
    const updated = {
      ...settings,
      scanMode: 'entry_exit',
    } as const;

    const exchange = UpdateSettingsExchangeSchema.parse({
      request: updated,
      response: updated,
    });

    expect(KioskSettingsSchema.parse(exchange.response)).toEqual(updated);
  });

  it('rejects inconsistent settings update responses', () => {
    expect(
      UpdateSettingsExchangeSchema.safeParse({
        request: {
          ...settings,
          scanMode: 'entry_exit',
        },
        response: settings,
      }).success,
    ).toBe(false);
  });

  it.each([
    {
      persisted: 'entry_only',
      presentation: 'ENTRY_ONLY',
    },
    {
      persisted: 'entry_exit',
      presentation: 'ENTRY_EXIT',
    },
  ] as const)(
    'preserves the $persisted mode representation boundary',
    ({ persisted, presentation }) => {
      const parsed = KioskSettingsSchema.parse({
        ...settings,
        scanMode: persisted,
      });

      expect(parsed.scanMode).toBe(persisted);

      expect(KioskModeSchema.parse(presentation)).toBe(presentation);

      expect(KioskModeSchema.safeParse(persisted).success).toBe(false);

      expect(
        KioskSettingsSchema.safeParse({
          ...settings,
          scanMode: presentation,
        }).success,
      ).toBe(false);
    },
  );
});

describe('Public kiosk-to-attendance workflow', () => {
  const scanId = '550e8400-e29b-41d4-a716-446655440000';
  const entryAt = '2026-12-12T04:30:00.000Z';
  const exitAt = '2026-12-12T05:00:00.000Z';

  const displayPerson = {
    firstName: 'Synthetic',
    department,
  };

  const entryRequest = {
    scanId,
    barcode: studentOne.xieId,
    scannedAt: entryAt,
  };

  const entryResponse = {
    outcome: 'WELCOME',
    attendanceAction: 'ENTRY',
    person: displayPerson,
    scannedAt: entryAt,
  } as const;

  const exitRequest = {
    scanId: '550e8400-e29b-41d4-a716-446655440001',
    barcode: studentOne.xieId,
    scannedAt: exitAt,
  };

  const exitResponse = {
    outcome: 'GOODBYE',
    attendanceAction: 'EXIT',
    person: displayPerson,
    scannedAt: exitAt,
  } as const;

  function syntheticOpenVisit() {
    return VisitRecordSchema.parse({
      ...visits[0]!,
      entryAt,
      exitAt: null,
      source: 'scan',
      mode: 'entry_exit',
      autoClosed: false,
    });
  }

  it('validates an entry exchange and synthetic attendance record', () => {
    const exchange = KioskScanExchangeSchema.parse({
      request: entryRequest,
      response: entryResponse,
    });

    const visit = syntheticOpenVisit();

    expect(exchange.response.outcome).toBe('WELCOME');
    expect(visit.entryAt).toBe(exchange.request.scannedAt);
    expect(visit.exitAt).toBeNull();
    expect(visit.source).toBe('scan');
  });

  it('validates an exit exchange and completed attendance record', () => {
    const exchange = KioskScanExchangeSchema.parse({
      request: exitRequest,
      response: exitResponse,
    });

    const visit = VisitRecordSchema.parse({
      ...syntheticOpenVisit(),
      exitAt: exchange.request.scannedAt,
    });

    expect(exchange.response.outcome).toBe('GOODBYE');
    expect(visit.entryAt).toBe(entryAt);
    expect(visit.exitAt).toBe(exitAt);
    expect(visit.autoClosed).toBe(false);
  });

  it('preserves distinct scan identifiers for entry and exit', () => {
    const entry = KioskScanRequestSchema.parse(entryRequest);
    const exit = KioskScanRequestSchema.parse(exitRequest);

    expect(entry.scanId).not.toBe(exit.scanId);
    expect(entry.barcode).toBe(exit.barcode);
  });

  it('keeps kiosk display data separate from attendance snapshots', () => {
    const response = KioskScanResponseSchema.parse(entryResponse);
    const visit = syntheticOpenVisit();

    if (response.outcome !== 'WELCOME') {
      throw new Error('Unexpected synthetic kiosk outcome');
    }

    expect(Object.keys(response.person).sort()).toEqual(['department', 'firstName']);

    expect(visit.xieId).toBe(studentOne.xieId);
    expect(visit.fullName).toBe(studentOne.fullName);
    expect(visit.year).toBe(studentOne.year);
    expect(visit.division).toBe(studentOne.division);
  });

  it.each(['INVALID_ID', 'INACTIVE_ID'] as const)(
    'preserves the privacy boundary for %s',
    (outcome) => {
      const exchange = KioskScanExchangeSchema.parse({
        request: entryRequest,
        response: {
          outcome,
          scannedAt: entryAt,
        },
      });

      expect('person' in exchange.response).toBe(false);
      expect('attendanceAction' in exchange.response).toBe(false);

      expect(
        KioskScanResponseSchema.safeParse({
          ...exchange.response,
          person: studentOne,
        }).success,
      ).toBe(false);
    },
  );

  it('represents a duplicate scan without an attendance action', () => {
    const exchange = KioskScanExchangeSchema.parse({
      request: entryRequest,
      response: {
        outcome: 'ALREADY_LOGGED',
        person: displayPerson,
        scannedAt: entryAt,
      },
    });

    expect(exchange.response.outcome).toBe('ALREADY_LOGGED');
    expect('attendanceAction' in exchange.response).toBe(false);
  });

  it('rejects a scanned attendance record as a manual entry result', () => {
    expect(
      ManualEntryResponseSchema.safeParse({
        visit: syntheticOpenVisit(),
      }).success,
    ).toBe(false);
  });

  it('rejects an entry-only visit containing an exit timestamp', () => {
    expect(
      VisitRecordSchema.safeParse({
        ...syntheticOpenVisit(),
        mode: 'entry_only',
        exitAt,
      }).success,
    ).toBe(false);
  });

  it('preserves historical visit mode after settings change', () => {
    const historical = VisitRecordSchema.parse({
      ...syntheticOpenVisit(),
      mode: 'entry_only',
    });

    const current = KioskSettingsSchema.parse({
      scanMode: 'entry_exit',
      duplicateWindowEntryOnlySeconds: 600,
      duplicateWindowEntryExitSeconds: 60,
      closeTime: '16:30',
    });

    expect(historical.mode).toBe('entry_only');
    expect(current.scanMode).toBe('entry_exit');
  });
});

describe('Public kiosk-to-reporting workflow', () => {
  const scanId = '550e8400-e29b-41d4-a716-446655440002';

  it.each([
    {
      timestamp: '2026-12-11T18:29:59.999Z',
      date: '2026-12-11',
    },
    {
      timestamp: '2026-12-11T18:30:00.000Z',
      date: '2026-12-12',
    },
    {
      timestamp: '2026-12-12T18:29:59.999Z',
      date: '2026-12-12',
    },
    {
      timestamp: '2026-12-12T18:30:00.000Z',
      date: '2026-12-13',
    },
  ])('assigns $timestamp to reporting date $date', ({ timestamp, date }) => {
    const exchange = KioskScanExchangeSchema.parse({
      request: {
        scanId,
        barcode: studentOne.xieId,
        scannedAt: timestamp,
      },
      response: {
        outcome: 'WELCOME',
        attendanceAction: 'ENTRY',
        person: {
          firstName: 'Synthetic',
          department,
        },
        scannedAt: timestamp,
      },
    });

    const visit = VisitRecordSchema.parse({
      ...visits[0]!,
      entryAt: exchange.request.scannedAt,
      exitAt: null,
      mode: 'entry_only',
      source: 'scan',
      autoClosed: false,
    });

    expect(getReportingDate(visit.entryAt)).toBe(date);

    const attendance = VisitsExchangeSchema.parse({
      query: {
        from: date,
        to: date,
      },
      response: {
        visits: [visit],
        nextCursor: null,
      },
    });

    const analytics = DailyAnalyticsExchangeSchema.parse({
      query: {
        from: date,
        to: date,
      },
      response: {
        daily: [
          {
            ...countVisits(attendance.response.visits),
            date,
          },
        ],
      },
    });

    expect(analytics.response.daily[0]?.date).toBe(date);
    expect(analytics.response.daily[0]?.totalVisits).toBe(1);
  });

  it('reports an entry-only scan without completed duration', () => {
    const visit = VisitRecordSchema.parse({
      ...visits[0]!,
      mode: 'entry_only',
      exitAt: null,
      autoClosed: false,
    });

    const summary = AnalyticsSummaryExchangeSchema.parse(
      reportingExchange(summaryReport([visit]), { mode: 'entry_only' }),
    );

    const duration = DurationDistributionExchangeSchema.parse(
      reportingExchange(distributionReport([visit]), { mode: 'entry_only' }),
    );

    expect(summary.response.totalVisits).toBe(1);
    expect(summary.response.averageDurationMinutes).toBeNull();
    expect(duration.response.entryOnlyVisits).toBe(1);
    expect(duration.response.completedVisits).toBe(0);

    expect(duration.response.distribution.every((row) => row.visitCount === 0)).toBe(true);
  });

  it('reports a completed scanned visit in duration analytics', () => {
    const visit = VisitRecordSchema.parse({
      ...visits[0]!,
      entryAt: '2026-12-12T04:30:00.000Z',
      exitAt: '2026-12-12T05:00:00.000Z',
      source: 'scan',
      mode: 'entry_exit',
      autoClosed: false,
    });

    const parsed = DurationDistributionExchangeSchema.parse(
      reportingExchange(distributionReport([visit])),
    );

    expect(parsed.response.completedVisits).toBe(1);
    expect(parsed.response.averageDurationMinutes).toBe(30);
    expect(parsed.response.minimumDurationMinutes).toBe(30);
    expect(parsed.response.maximumDurationMinutes).toBe(30);

    expect(parsed.response.distribution.map((row) => row.visitCount)).toEqual([0, 0, 1, 0, 0, 0]);
  });

  it('preserves the original reporting date during offline replay', () => {
    const original = '2026-12-11T18:29:59.999Z';
    const processing = '2026-12-12T10:00:00.000Z';

    const request = {
      scanId,
      barcode: studentOne.xieId,
      scannedAt: original,
    };

    const response = {
      outcome: 'WELCOME',
      attendanceAction: 'ENTRY',
      person: {
        firstName: 'Synthetic',
        department,
      },
      scannedAt: original,
    };

    const exchange = KioskScanExchangeSchema.parse({
      request,
      response,
    });

    expect(getReportingDate(exchange.response.scannedAt)).toBe('2026-12-11');

    expect(
      KioskScanExchangeSchema.safeParse({
        request,
        response: {
          ...response,
          scannedAt: processing,
        },
      }).success,
    ).toBe(false);
  });
});

describe('Public device authentication boundaries', () => {
  const device = {
    deviceId: '550e8400-e29b-41d4-a716-446655440010',
    deviceName: 'Library Entrance',
  };

  const replacement = {
    deviceId: '550e8400-e29b-41d4-a716-446655440011',
    deviceName: 'Library Entrance',
  };

  const staff = {
    id: '550e8400-e29b-41d4-a716-446655440012',
    xieId: 'STAFF001',
    fullName: 'Synthetic Librarian',
    email: 'librarian@example.com',
    role: 'librarian',
  };

  const request = {
    scanId: '550e8400-e29b-41d4-a716-446655440013',
    barcode: 'XIE0001',
    scannedAt: '2026-12-12T04:30:00.000Z',
  };

  const settings = {
    scanMode: 'entry_only',
    duplicateWindowEntryOnlySeconds: 600,
    duplicateWindowEntryExitSeconds: 60,
    closeTime: '16:30',
  };

  it('validates staff and device identity independently', () => {
    const staffResponse = AuthMeResponseSchema.parse({ staff });

    const deviceResponse = KioskDeviceMeResponseSchema.parse({
      device,
    });

    expect(staffResponse.staff.role).toBe('librarian');
    expect(deviceResponse.device).toEqual(device);
  });

  it('rejects device responses at the staff identity boundary', () => {
    const response = KioskDeviceMeResponseSchema.parse({
      device,
    });

    expect(AuthMeResponseSchema.safeParse(response).success).toBe(false);
  });

  it('rejects staff responses at the device identity boundary', () => {
    const response = AuthMeResponseSchema.parse({ staff });

    expect(KioskDeviceMeResponseSchema.safeParse(response).success).toBe(false);
  });

  it('rejects mixed staff and device identity responses', () => {
    const response = { staff, device };

    expect(AuthMeResponseSchema.safeParse(response).success).toBe(false);

    expect(KioskDeviceMeResponseSchema.safeParse(response).success).toBe(false);
  });

  it('consumes kiosk settings independently of device identity', () => {
    const identity = KioskDeviceMeResponseSchema.parse({
      device,
    });

    const operational = KioskSettingsSchema.parse(settings);

    expect(identity.device.deviceId).toBe(device.deviceId);
    expect(operational.scanMode).toBe('entry_only');

    expect(
      KioskSettingsSchema.safeParse({
        ...operational,
        deviceId: identity.device.deviceId,
      }).success,
    ).toBe(false);
  });

  it('keeps credential representations outside operational settings', () => {
    const credential = KioskDeviceTokenSchema.parse('A'.repeat(43));

    expect(
      KioskSettingsSchema.safeParse({
        ...settings,
        token: credential,
      }).success,
    ).toBe(false);
  });

  it('projects an administrative profile into a public identity response', () => {
    const profile = KioskDeviceProfileSchema.parse({
      ...device,
      isActive: true,
      createdAt: '2026-12-01T00:00:00Z',
      lastSeen: request.scannedAt,
    });

    const response = KioskDeviceMeResponseSchema.parse({
      device: {
        deviceId: profile.deviceId,
        deviceName: profile.deviceName,
      },
    });

    expect(response.device).toEqual(device);

    expect(
      KioskDeviceMeResponseSchema.safeParse({
        device: profile,
      }).success,
    ).toBe(false);
  });

  it('preserves scan payloads across independent credential representations', () => {
    const original = KioskScanRequestSchema.parse(request);

    const first = KioskDeviceTokenSchema.parse('A'.repeat(43));

    const second = KioskDeviceTokenSchema.parse('B'.repeat(42) + 'A');

    expect(first).not.toBe(second);

    const identity = KioskDeviceIdentitySchema.parse(device);
    const replay = KioskScanRequestSchema.parse(original);

    expect(identity.deviceId).toBe(device.deviceId);
    expect(replay).toEqual(original);

    expect(
      KioskScanRequestSchema.safeParse({
        ...replay,
        token: second,
      }).success,
    ).toBe(false);
  });

  it('distinguishes synthetic device owners without changing scan identifiers', () => {
    const first = KioskDeviceIdentitySchema.parse(device);
    const second = KioskDeviceIdentitySchema.parse(replacement);

    const scan = KioskScanRequestSchema.parse(request);

    const firstKey = [first.deviceId, scan.scanId];
    const secondKey = [second.deviceId, scan.scanId];

    expect(first.deviceName).toBe(second.deviceName);
    expect(firstKey).not.toEqual(secondKey);
    expect(firstKey[1]).toBe(secondKey[1]);
  });

  it('preserves attendance reporting independently of device metadata', () => {
    const identity = KioskDeviceIdentitySchema.parse(device);

    const exchange = KioskScanExchangeSchema.parse({
      request,
      response: {
        outcome: 'INVALID_ID',
        scannedAt: request.scannedAt,
      },
    });

    expect(getReportingDate(exchange.request.scannedAt)).toBe('2026-12-12');

    expect(
      KioskScanExchangeSchema.safeParse({
        ...exchange,
        device: identity,
      }).success,
    ).toBe(false);
  });
});
