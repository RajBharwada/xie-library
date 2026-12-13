import { z } from 'zod';

export const PERSON_TYPES = ['student', 'faculty'] as const;

export const PersonTypeSchema = z.enum(PERSON_TYPES);

export const ATTENDANCE_MODES = ['entry_only', 'entry_exit'] as const;

export const AttendanceModeSchema = z.enum(ATTENDANCE_MODES);

export const ATTENDANCE_SOURCES = ['scan', 'manual'] as const;

export const AttendanceSourceSchema = z.enum(ATTENDANCE_SOURCES);

export const DepartmentSchema = z.string().trim().min(1).max(128);

export const AcademicYearSchema = z.number().int().min(1).max(4);

export const DivisionSchema = z.string().trim().min(1).max(32);

export const DuplicateWindowSecondsSchema = z.number().int().min(1).max(86400);

export type PersonType = z.infer<typeof PersonTypeSchema>;

export type AttendanceMode = z.infer<typeof AttendanceModeSchema>;

export type AttendanceSource = z.infer<typeof AttendanceSourceSchema>;

export type AcademicYear = z.infer<typeof AcademicYearSchema>;
