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
  people: DashboardPerson[],
  filters: DashboardFilters,
): LibraryEntry[] {
  const filteredPeople = filterPeople(people, filters);
  const filteredPersonIds = new Set(filteredPeople.map((person) => person.id));

  return entries.filter((entry) => {
    const entryDate = entry.scannedAt.slice(0, 10);

    const matchesPerson = filteredPersonIds.has(entry.personId);
    const matchesStartDate = !filters.startDate || entryDate >= filters.startDate;
    const matchesEndDate = !filters.endDate || entryDate <= filters.endDate;

    return matchesPerson && matchesStartDate && matchesEndDate;
  });
}
