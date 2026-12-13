import { describe, expect, it } from 'vitest';

import { mockLibraryEntries } from '../../dev/libraryEntries';
import { mockPeople } from '../../dev/people';
import {
  calculateLibraryEntrySummary,
  calculateDailyLibraryEntries,
  calculateDepartmentLibraryEntries,
} from '../analytics';
import { filterLibraryEntries, filterPeople } from '../filters';
import type { DashboardFilters, LibraryEntry } from '../types';

const defaultFilters: DashboardFilters = {
  startDate: '',
  endDate: '',
  department: 'All',
  personType: 'All',
};

describe('Library dashboard filters', () => {
  it('returns all people when no filters are applied', () => {
    expect(filterPeople(mockPeople, defaultFilters)).toHaveLength(12);
  });

  it('filters people by department', () => {
    const result = filterPeople(mockPeople, {
      ...defaultFilters,
      department: 'Computer Engineering',
    });

    expect(result).toHaveLength(4);
    expect(result.every((person) => person.department === 'Computer Engineering')).toBe(true);
  });

  it('filters Computer Science and Engineering students', () => {
    const result = filterPeople(mockPeople, {
      ...defaultFilters,
      department: 'Computer Science and Engineering',
    });

    expect(result).toHaveLength(2);
    expect(result.every((person) => person.department === 'Computer Science and Engineering')).toBe(
      true,
    );
  });

  it('filters students', () => {
    const result = filterPeople(mockPeople, {
      ...defaultFilters,
      personType: 'Student',
    });

    expect(result).toHaveLength(10);
    expect(result.every((person) => person.personType === 'Student')).toBe(true);
  });

  it('filters faculty members', () => {
    const result = filterPeople(mockPeople, {
      ...defaultFilters,
      personType: 'Faculty',
    });

    expect(result).toHaveLength(2);
    expect(result.every((person) => person.personType === 'Faculty')).toBe(true);
  });

  it('filters library entries by India reporting date', () => {
    const result = filterLibraryEntries(mockLibraryEntries, {
      ...defaultFilters,
      startDate: '2026-12-11',
      endDate: '2026-12-11',
    });

    expect(result).toHaveLength(12);
    expect(result.every((entry) => entry.entryAt.startsWith('2026-12-11'))).toBe(true);
  });

  it('uses the India reporting date rather than the UTC calendar date', () => {
    const entry: LibraryEntry = {
      ...mockLibraryEntries[0]!,
      entryAt: '2026-12-10T18:45:00.000Z',
    };

    const result = filterLibraryEntries([entry], {
      ...defaultFilters,
      startDate: '2026-12-11',
      endDate: '2026-12-11',
    });

    expect(result).toHaveLength(1);
  });

  it('returns no entries when the date range has no records', () => {
    const result = filterLibraryEntries(mockLibraryEntries, {
      ...defaultFilters,
      startDate: '2026-12-12',
      endDate: '2026-12-13',
    });

    expect(result).toHaveLength(0);
  });

  it('filters entries by department and person type together', () => {
    const result = filterLibraryEntries(mockLibraryEntries, {
      ...defaultFilters,
      department: 'Computer Engineering',
      personType: 'Student',
    });

    expect(result).toHaveLength(7);
    expect(
      result.every(
        (entry) => entry.department === 'Computer Engineering' && entry.personType === 'student',
      ),
    ).toBe(true);
  });

  it('filters library entries by Computer Science and Engineering', () => {
    const result = filterLibraryEntries(mockLibraryEntries, {
      ...defaultFilters,
      department: 'Computer Science and Engineering',
    });

    expect(result).toHaveLength(4);
    expect(result.every((entry) => entry.department === 'Computer Science and Engineering')).toBe(
      true,
    );
  });
});

describe('Library dashboard analytics', () => {
  it('calculates library entry summary correctly', () => {
    const summary = calculateLibraryEntrySummary(mockLibraryEntries);

    expect(summary).toEqual({
      totalEntries: 24,
      uniqueVisitors: 12,
      studentEntries: 20,
      facultyEntries: 4,
    });
  });

  it('returns zero metrics for empty entries', () => {
    const summary = calculateLibraryEntrySummary([]);

    expect(summary).toEqual({
      totalEntries: 0,
      uniqueVisitors: 0,
      studentEntries: 0,
      facultyEntries: 0,
    });
  });

  it('counts repeat visits as separate entries', () => {
    const summary = calculateLibraryEntrySummary(mockLibraryEntries);

    expect(summary.totalEntries).toBe(24);
    expect(summary.uniqueVisitors).toBe(12);
  });

  it('groups library entries by India reporting date', () => {
    const result = calculateDailyLibraryEntries(mockLibraryEntries);

    expect(result).toEqual([
      { date: '2026-12-10', totalEntries: 12 },
      { date: '2026-12-11', totalEntries: 12 },
    ]);
  });

  it('groups library entries by department using visit snapshots', () => {
    const result = calculateDepartmentLibraryEntries(mockLibraryEntries);

    expect(result).toEqual([
      { department: 'Computer Engineering', totalEntries: 9 },
      { department: 'Computer Science and Engineering', totalEntries: 4 },
      { department: 'Electronics and Computer Engineering', totalEntries: 3 },
      { department: 'Information Technology', totalEntries: 8 },
    ]);
  });

  it('uses visit snapshot fields rather than current person profiles', () => {
    const originalEntry = mockLibraryEntries[0]!;

    const snapshotEntry: LibraryEntry = {
      ...originalEntry,
      department: 'Historical Department',
      personType: 'faculty',
      year: null,
      division: null,
    };

    const summary = calculateLibraryEntrySummary([snapshotEntry]);
    const departments = calculateDepartmentLibraryEntries([snapshotEntry]);

    expect(summary).toEqual({
      totalEntries: 1,
      uniqueVisitors: 1,
      studentEntries: 0,
      facultyEntries: 1,
    });

    expect(departments).toEqual([{ department: 'Historical Department', totalEntries: 1 }]);
  });

  it('filters entries using their visit snapshot fields', () => {
    const originalEntry = mockLibraryEntries[0]!;

    const snapshotEntry: LibraryEntry = {
      ...originalEntry,
      department: 'Historical Department',
    };

    const result = filterLibraryEntries([snapshotEntry], {
      ...defaultFilters,
      department: 'Historical Department',
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.department).toBe('Historical Department');
  });
});
