import { describe, expect, it } from 'vitest';

import {
  AcademicYearSchema,
  AttendanceModeSchema,
  AttendanceSourceSchema,
  DepartmentSchema,
  DivisionSchema,
  DuplicateWindowSecondsSchema,
  PersonTypeSchema,
} from '../../src/common/domain.js';

describe('Shared domain contracts', () => {
  it.each(['student', 'faculty'])('accepts person type %s', (value) => {
    expect(PersonTypeSchema.safeParse(value).success).toBe(true);
  });

  it.each(['Student', 'Faculty', 'admin', 'unknown'])('rejects person type %s', (value) => {
    expect(PersonTypeSchema.safeParse(value).success).toBe(false);
  });

  it.each(['entry_only', 'entry_exit'])('accepts attendance mode %s', (value) => {
    expect(AttendanceModeSchema.safeParse(value).success).toBe(true);
  });

  it.each(['ENTRY_ONLY', 'ENTRY_EXIT', 'invalid'])(
    'rejects noncanonical attendance mode %s',
    (value) => {
      expect(AttendanceModeSchema.safeParse(value).success).toBe(false);
    },
  );

  it.each(['scan', 'manual'])('accepts attendance source %s', (value) => {
    expect(AttendanceSourceSchema.safeParse(value).success).toBe(true);
  });

  it('rejects unsupported attendance sources', () => {
    expect(AttendanceSourceSchema.safeParse('automatic').success).toBe(false);
  });

  it.each([1, 2, 3, 4])('accepts academic year %s', (value) => {
    expect(AcademicYearSchema.safeParse(value).success).toBe(true);
  });

  it.each([0, 5, -1, 1.5, '1', null])('rejects academic year %s', (value) => {
    expect(AcademicYearSchema.safeParse(value).success).toBe(false);
  });

  it('trims department names', () => {
    expect(DepartmentSchema.parse('  Computer Engineering  ')).toBe('Computer Engineering');
  });

  it('rejects empty department names', () => {
    expect(DepartmentSchema.safeParse('   ').success).toBe(false);
  });

  it('trims division names', () => {
    expect(DivisionSchema.parse(' A ')).toBe('A');
  });

  it('rejects empty division names', () => {
    expect(DivisionSchema.safeParse('').success).toBe(false);
  });

  describe('Department and division length constraints', () => {
    it.each([1, 32, 33, 64, 128])('accepts department length %i', (length) => {
      const value = 'A'.repeat(length);

      expect(DepartmentSchema.parse(value)).toBe(value);
    });

    it.each([129, 256])('rejects department length %i', (length) => {
      expect(DepartmentSchema.safeParse('A'.repeat(length)).success).toBe(false);
    });

    it.each(['', null, undefined, 123, {}, []])('rejects invalid department value %j', (value) => {
      expect(DepartmentSchema.safeParse(value).success).toBe(false);
    });

    it('normalizes department before applying the length limit', () => {
      const value = 'A'.repeat(128);

      expect(DepartmentSchema.parse(`  ${value}  `)).toBe(value);
    });

    it.each([1, 16, 32])('accepts division length %i', (length) => {
      const value = 'A'.repeat(length);

      expect(DivisionSchema.parse(value)).toBe(value);
    });

    it.each([33, 64, 128])('rejects division length %i', (length) => {
      expect(DivisionSchema.safeParse('A'.repeat(length)).success).toBe(false);
    });

    it.each(['   ', null, undefined, 123, {}, []])('rejects invalid division value %j', (value) => {
      expect(DivisionSchema.safeParse(value).success).toBe(false);
    });

    it('normalizes division before applying the length limit', () => {
      const value = 'A'.repeat(32);

      expect(DivisionSchema.parse(`  ${value}  `)).toBe(value);
    });
  });

  it.each([1, 60, 600, 86400])('accepts duplicate window %s', (value) => {
    expect(DuplicateWindowSecondsSchema.safeParse(value).success).toBe(true);
  });

  it.each([0, -1, 86401, 1.5, '60', null, Infinity])('rejects duplicate window %s', (value) => {
    expect(DuplicateWindowSecondsSchema.safeParse(value).success).toBe(false);
  });
});
