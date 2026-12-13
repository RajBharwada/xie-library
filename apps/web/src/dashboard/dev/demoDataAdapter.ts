import { mockPeople } from './people';
import { mockLibraryEntries } from './libraryEntries';

if (!import.meta.env.DEV) {
  throw new Error('Demo attendance data is available only in development.');
}

export function getDemoDashboardData() {
  return {
    people: mockPeople,
    entries: mockLibraryEntries,
  };
}
