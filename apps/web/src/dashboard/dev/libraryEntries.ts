import { VisitRecordSchema } from '@xie-library/shared';

import type { LibraryEntry } from '../data/types';
import { mockPeople } from './people';

function createDemoVisit(id: number, personId: string, istEntryAt: string): LibraryEntry {
  const person = mockPeople.find((item) => item.id === personId);

  if (!person) {
    throw new Error(`Unknown demo person: ${personId}`);
  }

  const entryAt = new Date(`${istEntryAt}+05:30`).toISOString();

  const visit = {
    id: String(id),
    xieId: person.institutionalId,
    fullName: person.name,
    department: person.department,
    entryAt,
    exitAt: null,
    source: 'scan',
    mode: 'entry_only',
    autoClosed: false,
    personType: person.personType.toLowerCase(),
    year:
      person.personType === 'Student'
        ? ({ FE: 1, SE: 2, TE: 3, BE: 4 } as const)[person.year as 'FE' | 'SE' | 'TE' | 'BE']
        : null,
    division: person.personType === 'Student' ? person.division : null,
  };

  return VisitRecordSchema.parse(visit);
}

export const mockLibraryEntries: LibraryEntry[] = [
  // 10 December 2026
  createDemoVisit(1, 'P001', '2026-12-10T09:05:00'),
  createDemoVisit(2, 'P002', '2026-12-10T09:25:00'),
  createDemoVisit(3, 'P004', '2026-12-10T10:10:00'),
  createDemoVisit(4, 'P005', '2026-12-10T10:32:00'),
  createDemoVisit(5, 'P006', '2026-12-10T11:15:00'),
  createDemoVisit(6, 'P008', '2026-12-10T11:40:00'),
  createDemoVisit(7, 'P009', '2026-12-10T12:05:00'),
  createDemoVisit(8, 'P010', '2026-12-10T13:20:00'),
  createDemoVisit(9, 'P001', '2026-12-10T14:10:00'),
  createDemoVisit(10, 'P003', '2026-12-10T15:00:00'),
  createDemoVisit(21, 'P011', '2026-12-10T10:50:00'),
  createDemoVisit(22, 'P012', '2026-12-10T14:30:00'),

  // 11 December 2026
  createDemoVisit(11, 'P001', '2026-12-11T09:00:00'),
  createDemoVisit(12, 'P002', '2026-12-11T09:35:00'),
  createDemoVisit(13, 'P003', '2026-12-11T10:20:00'),
  createDemoVisit(14, 'P004', '2026-12-11T10:45:00'),
  createDemoVisit(15, 'P005', '2026-12-11T11:10:00'),
  createDemoVisit(16, 'P007', '2026-12-11T11:55:00'),
  createDemoVisit(17, 'P008', '2026-12-11T12:30:00'),
  createDemoVisit(18, 'P009', '2026-12-11T13:15:00'),
  createDemoVisit(19, 'P010', '2026-12-11T14:05:00'),
  createDemoVisit(20, 'P001', '2026-12-11T15:25:00'),
  createDemoVisit(23, 'P011', '2026-12-11T11:30:00'),
  createDemoVisit(24, 'P012', '2026-12-11T14:45:00'),
];
