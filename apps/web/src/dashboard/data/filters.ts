import { getReportingDate } from '@xie-library/shared';

import type { DashboardFilters, DashboardPerson, LibraryEntry } from './types';

export function filterPeople(
  people: DashboardPerson[],
  filters: DashboardFilters,
): DashboardPerson[] {
  return people.filter((person) => {
    const matchesDepartment =
      filters.department === 'All' || person.department === filters.department;

    const matchesPersonType =
      filters.personType === 'All' || person.personType === filters.personType;

    return matchesDepartment && matchesPersonType;
  });
}

export function filterLibraryEntries(
  entries: LibraryEntry[],
  filters: DashboardFilters,
): LibraryEntry[] {
  return entries.filter((entry) => {
    const entryDate = getReportingDate(entry.entryAt);

    const matchesDepartment =
      filters.department === 'All' || entry.department === filters.department;

    const matchesPersonType =
      filters.personType === 'All' || entry.personType === filters.personType.toLowerCase();

    const matchesStartDate = !filters.startDate || entryDate >= filters.startDate;
    const matchesEndDate = !filters.endDate || entryDate <= filters.endDate;

    return matchesDepartment && matchesPersonType && matchesStartDate && matchesEndDate;
  });
}
