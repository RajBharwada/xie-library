import type {
  DashboardPerson,
  LibraryEntry,
  LibraryEntrySummary,
  DailyLibraryEntries,
  DepartmentLibraryEntries,
} from './types';

export function calculateLibraryEntrySummary(
  entries: LibraryEntry[],
  people: DashboardPerson[],
): LibraryEntrySummary {
  const personMap = new Map(people.map((person) => [person.id, person]));

  const uniqueVisitorIds = new Set(entries.map((entry) => entry.personId));

  const studentEntries = entries.filter(
    (entry) => personMap.get(entry.personId)?.personType === 'Student',
  ).length;

  const facultyEntries = entries.filter(
    (entry) => personMap.get(entry.personId)?.personType === 'Faculty',
  ).length;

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
    const date = entry.scannedAt.slice(0, 10);
    dailyMap.set(date, (dailyMap.get(date) ?? 0) + 1);
  }

  return Array.from(dailyMap, ([date, totalEntries]) => ({
    date,
    totalEntries,
  })).sort((a, b) => a.date.localeCompare(b.date));
}

export function calculateDepartmentLibraryEntries(
  entries: LibraryEntry[],
  people: DashboardPerson[],
): DepartmentLibraryEntries[] {
  const personDepartments = new Map(people.map((person) => [person.id, person.department]));

  const departmentMap = new Map<string, number>();

  for (const entry of entries) {
    const department = personDepartments.get(entry.personId);

    if (!department) continue;

    departmentMap.set(department, (departmentMap.get(department) ?? 0) + 1);
  }

  return Array.from(departmentMap, ([department, totalEntries]) => ({
    department,
    totalEntries,
  })).sort((a, b) => a.department.localeCompare(b.department));
}
