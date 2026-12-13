import { describe, expect, it } from 'vitest';

import { compareUtcTimestamps } from '../../src/common/timestamp-comparison.js';

const prefix = '2026-12-12T04:30:00';

describe('UTC timestamp comparison', () => {
  describe('fractional-second ordering', () => {
    const cases = [
      { left: '.001', right: '.002', expected: -1 },
      { left: '.002', right: '.001', expected: 1 },
      { left: '.000100', right: '.000900', expected: -1 },
      { left: '.000900', right: '.000100', expected: 1 },
      { left: '.000000001', right: '.000000002', expected: -1 },
      { left: '.000000002', right: '.000000001', expected: 1 },
      { left: '.123456789001', right: '.123456789002', expected: -1 },
      { left: '.123456789002', right: '.123456789001', expected: 1 },
      { left: '.1', right: '.100001', expected: -1 },
      { left: '.100001', right: '.1', expected: 1 },
      { left: '', right: '.000001', expected: -1 },
      { left: '.000001', right: '', expected: 1 },
      { left: '.001', right: '.01', expected: -1 },
      { left: '.01', right: '.001', expected: 1 },
      { left: '.9', right: '.89', expected: 1 },
      { left: '.89', right: '.9', expected: -1 },
    ] as const;

    it.each(cases)('compares $left against $right', ({ left, right, expected }) => {
      expect(compareUtcTimestamps(`${prefix}${left}Z`, `${prefix}${right}Z`)).toBe(expected);
    });
  });

  describe('equivalent timestamps', () => {
    const cases = [
      { left: '', right: '' },
      { left: '', right: '.0' },
      { left: '.0', right: '.000000000000' },
      { left: '.1', right: '.10' },
      { left: '.1', right: '.100000' },
      { left: '.123', right: '.123000000' },
      { left: '.000001', right: '.000001000' },
      { left: '.999999999999', right: '.999999999999' },
    ];

    it.each(cases)('treats $left and $right as equivalent', ({ left, right }) => {
      expect(compareUtcTimestamps(`${prefix}${left}Z`, `${prefix}${right}Z`)).toBe(0);

      expect(compareUtcTimestamps(`${prefix}${right}Z`, `${prefix}${left}Z`)).toBe(0);
    });
  });

  describe('calendar boundaries', () => {
    const cases = [
      {
        earlier: '2026-12-12T04:30:00.999999999Z',
        later: '2026-12-12T04:30:01Z',
      },
      {
        earlier: '2026-12-12T04:30:59.999999Z',
        later: '2026-12-12T04:31:00Z',
      },
      {
        earlier: '2026-12-12T04:59:59.999999Z',
        later: '2026-12-12T05:00:00Z',
      },
      {
        earlier: '2026-12-12T23:59:59.999999Z',
        later: '2026-12-13T00:00:00Z',
      },
      {
        earlier: '2026-11-30T23:59:59.999999Z',
        later: '2026-12-01T00:00:00Z',
      },
      {
        earlier: '2026-12-31T23:59:59.999999Z',
        later: '2027-01-01T00:00:00Z',
      },
      {
        earlier: '2024-02-28T23:59:59.999999Z',
        later: '2024-02-29T00:00:00Z',
      },
      {
        earlier: '2024-02-29T23:59:59.999999Z',
        later: '2024-03-01T00:00:00Z',
      },
      {
        earlier: '0000-12-31T23:59:59.999999Z',
        later: '0001-01-01T00:00:00Z',
      },
      {
        earlier: '9999-12-31T23:59:59.999998Z',
        later: '9999-12-31T23:59:59.999999Z',
      },
    ];

    it.each(cases)('orders $earlier before $later', ({ earlier, later }) => {
      expect(compareUtcTimestamps(earlier, later)).toBe(-1);
      expect(compareUtcTimestamps(later, earlier)).toBe(1);
    });
  });

  describe('malformed input safety', () => {
    const valid = `${prefix}.000Z`;

    const malformed = [
      { name: 'undefined', value: undefined },
      { name: 'null', value: null },
      { name: 'zero', value: 0 },
      { name: 'negative number', value: -1 },
      { name: 'NaN', value: NaN },
      { name: 'Infinity', value: Infinity },
      { name: 'boolean', value: true },
      { name: 'object', value: {} },
      { name: 'empty array', value: [] },
      { name: 'nonempty array', value: [valid] },
      { name: 'Date object', value: new Date(valid) },
      { name: 'empty string', value: '' },
      { name: 'invalid string', value: 'INVALID' },
      { name: 'date only', value: '2026-12-12' },
      { name: 'missing UTC suffix', value: prefix },
      { name: 'UTC offset', value: `${prefix}+00:00` },
      { name: 'non-UTC offset', value: `${prefix}+05:30` },
      { name: 'invalid month', value: '2026-13-12T04:30:00Z' },
      { name: 'invalid day', value: '2026-12-32T04:30:00Z' },
      { name: 'invalid hour', value: '2026-12-12T25:30:00Z' },
      { name: 'empty fraction', value: `${prefix}.Z` },
    ];

    it.each(malformed)('safely rejects $name', ({ value }) => {
      expect(compareUtcTimestamps(value, valid)).toBeNull();
      expect(compareUtcTimestamps(valid, value)).toBeNull();
      expect(compareUtcTimestamps(value, value)).toBeNull();
    });
  });

  it('preserves fractions longer than twelve digits', () => {
    const earlier = `${prefix}.${'0'.repeat(40)}1Z`;
    const later = `${prefix}.${'0'.repeat(40)}2Z`;

    expect(compareUtcTimestamps(earlier, later)).toBe(-1);
    expect(compareUtcTimestamps(later, earlier)).toBe(1);
  });

  it('remains usable after malformed input', () => {
    expect(compareUtcTimestamps([], null)).toBeNull();

    expect(compareUtcTimestamps(`${prefix}.000001Z`, `${prefix}.000002Z`)).toBe(-1);
  });
});
