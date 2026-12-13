import { getReportingDate } from '@xie-library/shared';

import type {
  LibraryEntry,
  LibraryEntrySummary,
  DailyLibraryEntries,
  DepartmentLibraryEntries,
} from './types';

export function calculateLibraryEntrySummary(entries: LibraryEntry[]): LibraryEntrySummary {
  const uniqueVisitorIds = new Set(entries.map((entry) => entry.xieId));

  const studentEntries = entries.filter((entry) => entry.personType === 'student').length;

  const facultyEntries = entries.filter((entry) => entry.personType === 'faculty').length;

  return {
    totalEntries: entries.length,
    uniqueVisitors: uniqueVisitorIds.size,
    studentEntries,
    facultyEntries,
  };
}

export function calculateDailyLibraryEntries(entries: LibraryEntry[]): DailyLibraryEntries[] {
  const dailyMap = new Map<string, number>();

  for (const entry of entries) {
    const date = getReportingDate(entry.entryAt);
    dailyMap.set(date, (dailyMap.get(date) ?? 0) + 1);
  }

  return Array.from(dailyMap, ([date, totalEntries]) => ({
    date,
    totalEntries,
  })).sort((a, b) => a.date.localeCompare(b.date));
}

export function calculateDepartmentLibraryEntries(
  entries: LibraryEntry[],
): DepartmentLibraryEntries[] {
  const departmentMap = new Map<string, number>();

  for (const entry of entries) {
    departmentMap.set(entry.department, (departmentMap.get(entry.department) ?? 0) + 1);
  }

  return Array.from(departmentMap, ([department, totalEntries]) => ({
    department,
    totalEntries,
  })).sort((a, b) => a.department.localeCompare(b.department));
}
