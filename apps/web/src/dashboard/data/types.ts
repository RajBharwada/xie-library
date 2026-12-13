import type { VisitRecord } from '@xie-library/shared';

export type PersonType = 'Student' | 'Faculty';

export interface DashboardPerson {
  id: string;
  name: string;
  barcode: string;
  institutionalId: string;
  personType: PersonType;
  department: string;
  year: string;
  division: string;
  email: string;
}

export type LibraryEntry = VisitRecord;

export interface DashboardFilters {
  startDate: string;
  endDate: string;
  department: string;
  personType: PersonType | 'All';
}

export interface LibraryEntrySummary {
  totalEntries: number;
  uniqueVisitors: number;
  studentEntries: number;
  facultyEntries: number;
}

export interface DailyLibraryEntries {
  date: string;
  totalEntries: number;
}

export interface DepartmentLibraryEntries {
  department: string;
  totalEntries: number;
}
