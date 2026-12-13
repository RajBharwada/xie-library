import { describe, expect, it } from 'vitest';

import { compareUtcTimestamps, UtcTimestampSchema } from '@xie-library/shared';

type SyntheticQueuedScan = Readonly<{
  scanId: string;
  barcode: string;
  scannedAt: string;
}>;

const BASE = '2026-12-12T10:00:00';

function scan(scanId: string, scannedAt: string): SyntheticQueuedScan {
  return {
    scanId,
    barcode: 'SYNTHETIC-001',
    scannedAt,
  };
}

/**
 * Test-only consumer example.
 *
 * This is not the production kiosk queue implementation.
 * The secondary identifier demonstrates deterministic ordering,
 * not insertion-order FIFO semantics.
 */
function orderScans(scans: readonly SyntheticQueuedScan[]): SyntheticQueuedScan[] {
  for (const record of scans) {
    if (!UtcTimestampSchema.safeParse(record.scannedAt).success) {
      throw new TypeError('Invalid queued scan timestamp');
    }
  }

  return [...scans].sort((left, right) => {
    const comparison = compareUtcTimestamps(left.scannedAt, right.scannedAt);

    if (comparison === null) {
      throw new TypeError('Invalid queued scan timestamp');
    }

    if (comparison !== 0) {
      return comparison;
    }

    if (left.scanId < right.scanId) {
      return -1;
    }

    if (left.scanId > right.scanId) {
      return 1;
    }

    return 0;
  });
}

function identifiers(scans: readonly SyntheticQueuedScan[]): string[] {
  return scans.map((record) => record.scanId);
}

describe('Canonical timestamp ordering for shared consumers', () => {
  it('TSO-01: exposes the comparator through the package root', () => {
    expect(typeof compareUtcTimestamps).toBe('function');

    expect(compareUtcTimestamps(`${BASE}Z`, `${BASE}.000Z`)).toBe(0);
  });

  it('TSO-02: orders whole seconds before later fractions', () => {
    const records = [scan('later', `${BASE}.100Z`), scan('earlier', `${BASE}Z`)];

    expect(identifiers(orderScans(records))).toEqual(['earlier', 'later']);
  });

  it('TSO-03: recognizes equivalent fractional representations', () => {
    expect(compareUtcTimestamps(`${BASE}.1Z`, `${BASE}.100Z`)).toBe(0);

    expect(compareUtcTimestamps(`${BASE}Z`, `${BASE}.000000Z`)).toBe(0);
  });

  it('TSO-04: preserves sub-millisecond chronological ordering', () => {
    const records = [scan('later', `${BASE}.000002Z`), scan('earlier', `${BASE}.000001Z`)];

    expect(identifiers(orderScans(records))).toEqual(['earlier', 'later']);
  });

  it('TSO-05: preserves long fractional precision', () => {
    const prefix = '0'.repeat(45);

    const records = [scan('later', `${BASE}.${prefix}2Z`), scan('earlier', `${BASE}.${prefix}1Z`)];

    expect(identifiers(orderScans(records))).toEqual(['earlier', 'later']);
  });

  it.each([
    {
      name: 'TSO-06: UTC midnight boundary',
      earlier: '2026-12-12T23:59:59.999999Z',
      later: '2026-12-13T00:00:00Z',
    },
    {
      name: 'TSO-07: month boundary',
      earlier: '2026-11-30T23:59:59.999999Z',
      later: '2026-12-01T00:00:00Z',
    },
    {
      name: 'TSO-08: year boundary',
      earlier: '2026-12-31T23:59:59.999999Z',
      later: '2027-01-01T00:00:00Z',
    },
  ])('$name', ({ earlier, later }) => {
    expect(identifiers(orderScans([scan('later', later), scan('earlier', earlier)]))).toEqual([
      'earlier',
      'later',
    ]);
  });

  it('TSO-09: uses deterministic secondary ordering for equal instants', () => {
    const records = [
      scan('scan-c', `${BASE}.1000Z`),
      scan('scan-a', `${BASE}.1Z`),
      scan('scan-b', `${BASE}.100Z`),
    ];

    expect(identifiers(orderScans(records))).toEqual(['scan-a', 'scan-b', 'scan-c']);
  });

  it('TSO-10: produces consistent ordering across input permutations', () => {
    const a = scan('a', `${BASE}Z`);
    const b = scan('b', `${BASE}.0001Z`);
    const c = scan('c', `${BASE}.000100Z`);

    const permutations = [
      [a, b, c],
      [a, c, b],
      [b, a, c],
      [b, c, a],
      [c, a, b],
      [c, b, a],
    ];

    for (const records of permutations) {
      expect(identifiers(orderScans(records))).toEqual(['a', 'b', 'c']);
    }
  });

  it('TSO-11: preserves original timestamp representations', () => {
    const records = [scan('b', `${BASE}.1000Z`), scan('a', `${BASE}.1Z`)];

    const ordered = orderScans(records);

    expect(ordered.map((record) => record.scannedAt)).toEqual([`${BASE}.1Z`, `${BASE}.1000Z`]);
  });

  it('TSO-12: preserves original payloads and input array ordering', () => {
    const later = Object.freeze(scan('later', `${BASE}.1Z`));

    const earlier = Object.freeze(scan('earlier', `${BASE}Z`));

    const records = Object.freeze([later, earlier]);

    const before = JSON.stringify(records);

    const ordered = orderScans(records);

    expect(JSON.stringify(records)).toBe(before);
    expect(ordered).not.toBe(records);
    expect(ordered[0]).toBe(earlier);
    expect(ordered[1]).toBe(later);
  });

  it('TSO-13: rejects invalid persisted timestamps before sorting', () => {
    const invalid = scan('invalid', 'not-a-timestamp');

    expect(() => orderScans([invalid])).toThrow(TypeError);

    expect(() => orderScans([scan('valid', `${BASE}Z`), invalid])).toThrow(TypeError);
  });

  it('TSO-14: rejects non-string timestamp operands', () => {
    const invalidValues: unknown[] = [null, undefined, 0, true, {}, []];

    for (const value of invalidValues) {
      expect(compareUtcTimestamps(value, `${BASE}Z`)).toBeNull();

      expect(compareUtcTimestamps(`${BASE}Z`, value)).toBeNull();
    }
  });

  it('TSO-15: handles an empty queue', () => {
    expect(orderScans([])).toEqual([]);
  });

  it('TSO-16: handles a single valid queued scan', () => {
    const record = scan('single', `${BASE}.123456Z`);

    expect(orderScans([record])).toEqual([record]);
  });

  it('TSO-17: preserves comparator antisymmetry', () => {
    const timestamps = [
      `${BASE}Z`,
      `${BASE}.000001Z`,
      `${BASE}.1Z`,
      `${BASE}.100Z`,
      `${BASE}.999999Z`,
      '2026-12-12T10:00:01Z',
    ];

    for (const left of timestamps) {
      for (const right of timestamps) {
        const forward = compareUtcTimestamps(left, right);
        const reverse = compareUtcTimestamps(right, left);

        expect(forward).not.toBeNull();
        expect(reverse).not.toBeNull();

        expect(reverse).toBe(forward === -1 ? 1 : forward === 1 ? -1 : 0);
      }
    }
  });

  it('TSO-18: preserves comparator transitivity', () => {
    const timestamps = [
      `${BASE}Z`,
      `${BASE}.000001Z`,
      `${BASE}.1Z`,
      `${BASE}.100Z`,
      `${BASE}.999999Z`,
      '2026-12-12T10:00:01Z',
    ];

    for (const a of timestamps) {
      for (const b of timestamps) {
        for (const c of timestamps) {
          const ab = compareUtcTimestamps(a, b);
          const bc = compareUtcTimestamps(b, c);
          const ac = compareUtcTimestamps(a, c);

          expect(ab).not.toBeNull();
          expect(bc).not.toBeNull();
          expect(ac).not.toBeNull();

          if (ab !== null && bc !== null && ab <= 0 && bc <= 0) {
            expect(ac).not.toBeNull();
            expect(ac).toBeLessThanOrEqual(0);
          }
        }
      }
    }
  });
});
