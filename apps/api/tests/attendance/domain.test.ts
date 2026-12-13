import { describe, expect, it } from 'vitest';

import type { VisitRecord } from '@xie-library/shared';

import {
  classifyVisit,
  canRecordExit,
  canAutomaticallyClose,
  isDurationEligible,
} from '../../src/attendance/domain.js';

const entryAt = '2026-12-13T04:00:00.123456Z';

const openVisit: VisitRecord = {
  id: '1',
  xieId: 'TEST-001',
  fullName: 'Test Student',
  personType: 'student',
  department: 'Engineering',
  year: 1,
  division: 'A',
  entryAt,
  exitAt: null,
  mode: 'entry_exit',
  source: 'scan',
  autoClosed: false,
};

describe('attendance domain', () => {
  it('classifies open visits', () => {
    expect(classifyVisit(openVisit)).toBe('open');
  });

  it('classifies entry-only visits', () => {
    expect(
      classifyVisit({
        ...openVisit,
        mode: 'entry_only',
      }),
    ).toBe('entry_only');
  });

  it('classifies completed visits', () => {
    expect(
      classifyVisit({
        ...openVisit,
        exitAt: '2026-12-13T05:00:00Z',
      }),
    ).toBe('completed');
  });

  it('classifies automatically closed visits', () => {
    expect(
      classifyVisit({
        ...openVisit,
        autoClosed: true,
      }),
    ).toBe('auto_closed');
  });

  it('rejects inconsistent entry-only records', () => {
    expect(() =>
      classifyVisit({
        ...openVisit,
        mode: 'entry_only',
        autoClosed: true,
      }),
    ).toThrow();
  });

  it('rejects exits before entry at fractional precision', () => {
    expect(canRecordExit(openVisit, '2026-12-13T04:00:00.123455Z')).toBe(false);
  });

  it('permits structurally valid later exits', () => {
    expect(canRecordExit(openVisit, '2026-12-13T04:00:00.123457Z')).toBe(true);
  });

  it('recognizes equivalent entry and exit instants', () => {
    expect(canRecordExit(openVisit, '2026-12-13T04:00:00.1234560Z')).toBe(true);
  });

  it('does not permit exits from entry-only visits', () => {
    expect(canRecordExit({ ...openVisit, mode: 'entry_only' }, '2026-12-13T05:00:00Z')).toBe(false);
  });

  it('does not reopen automatically closed visits', () => {
    expect(canRecordExit({ ...openVisit, autoClosed: true }, '2026-12-13T05:00:00Z')).toBe(false);
  });

  it('only permits automatic closure of open visits', () => {
    expect(canAutomaticallyClose(openVisit)).toBe(true);

    expect(
      canAutomaticallyClose({
        ...openVisit,
        mode: 'entry_only',
      }),
    ).toBe(false);

    expect(
      canAutomaticallyClose({
        ...openVisit,
        autoClosed: true,
      }),
    ).toBe(false);
  });

  it('only includes completed visits in duration statistics', () => {
    expect(isDurationEligible(openVisit)).toBe(false);

    expect(
      isDurationEligible({
        ...openVisit,
        mode: 'entry_only',
      }),
    ).toBe(false);

    expect(
      isDurationEligible({
        ...openVisit,
        autoClosed: true,
      }),
    ).toBe(false);

    expect(
      isDurationEligible({
        ...openVisit,
        exitAt: '2026-12-13T05:00:00Z',
      }),
    ).toBe(true);
  });
});
