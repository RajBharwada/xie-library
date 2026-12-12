import { describe, expect, it } from 'vitest';

import { mockLibraryEntries } from '../../dev/libraryEntries';
import { mockPeople } from '../../dev/people';
import {
  calculateLibraryEntrySummary,
  calculateDailyLibraryEntries,
  calculateDepartmentLibraryEntries,
} from '../analytics';
import { filterLibraryEntries, filterPeople } from '../filters';
import type { DashboardFilters } from '../types';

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

  it('filters library entries by date range', () => {
    const result = filterLibraryEntries(mockLibraryEntries, mockPeople, {
      ...defaultFilters,
      startDate: '2026-12-11',
      endDate: '2026-12-11',
    });

    expect(result).toHaveLength(12);
    expect(result.every((entry) => entry.scannedAt.startsWith('2026-12-11'))).toBe(true);
  });

  it('returns no entries when the date range has no records', () => {
    const result = filterLibraryEntries(mockLibraryEntries, mockPeople, {
      ...defaultFilters,
      startDate: '2026-12-12',
      endDate: '2026-12-13',
    });

    expect(result).toHaveLength(0);
  });

  it('filters entries by department and person type together', () => {
    const result = filterLibraryEntries(mockLibraryEntries, mockPeople, {
      ...defaultFilters,
      department: 'Computer Engineering',
      personType: 'Student',
    });

    expect(result).toHaveLength(7);
    expect(
      result.every((entry) => {
        const person = mockPeople.find((item) => item.id === entry.personId);
        return person?.department === 'Computer Engineering' && person.personType === 'Student';
      }),
    ).toBe(true);
  });

  it('filters library entries by Computer Science and Engineering', () => {
    const result = filterLibraryEntries(mockLibraryEntries, mockPeople, {
      ...defaultFilters,
      department: 'Computer Science and Engineering',
    });

    expect(result).toHaveLength(4);
    expect(
      result.every(
        (entry) =>
          mockPeople.find((person) => person.id === entry.personId)?.department ===
          'Computer Science and Engineering',
      ),
    ).toBe(true);
  });
});

describe('Library dashboard analytics', () => {
  it('calculates library entry summary correctly', () => {
    const summary = calculateLibraryEntrySummary(mockLibraryEntries, mockPeople);

    expect(summary).toEqual({
      totalEntries: 24,
      uniqueVisitors: 12,
      studentEntries: 20,
      facultyEntries: 4,
    });
  });

  it('returns zero metrics for empty entries', () => {
    const summary = calculateLibraryEntrySummary([], []);

    expect(summary).toEqual({
      totalEntries: 0,
      uniqueVisitors: 0,
      studentEntries: 0,
      facultyEntries: 0,
    });
  });

  it('counts repeat visits as separate entries', () => {
    const summary = calculateLibraryEntrySummary(mockLibraryEntries, mockPeople);

    expect(summary.totalEntries).toBe(24);
    expect(summary.uniqueVisitors).toBe(12);
  });

  it('groups library entries by date', () => {
    const result = calculateDailyLibraryEntries(mockLibraryEntries);

    expect(result).toEqual([
      { date: '2026-12-10', totalEntries: 12 },
      { date: '2026-12-11', totalEntries: 12 },
    ]);
  });

  it('groups library entries by department', () => {
    const result = calculateDepartmentLibraryEntries(mockLibraryEntries, mockPeople);

    expect(result).toEqual([
      { department: 'Computer Engineering', totalEntries: 9 },
      { department: 'Computer Science and Engineering', totalEntries: 4 },
      { department: 'Electronics and Computer Engineering', totalEntries: 3 },
      { department: 'Information Technology', totalEntries: 8 },
    ]);
  });

  it('ignores entries with unknown person IDs in category and department totals', () => {
    const entriesWithUnknownPerson = [
      ...mockLibraryEntries,
      {
        id: 'L025',
        personId: 'UNKNOWN',
        scannedAt: '2026-12-11T16:00:00',
      },
    ];

    const summary = calculateLibraryEntrySummary(entriesWithUnknownPerson, mockPeople);

    const departments = calculateDepartmentLibraryEntries(entriesWithUnknownPerson, mockPeople);

    expect(summary.totalEntries).toBe(25);
    expect(summary.uniqueVisitors).toBe(13);
    expect(summary.studentEntries + summary.facultyEntries).toBe(24);
    expect(departments.reduce((total, item) => total + item.totalEntries, 0)).toBe(24);
  });
});
