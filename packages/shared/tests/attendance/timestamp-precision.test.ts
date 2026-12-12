import { describe, expect, it } from 'vitest';

import {
  PersonVisitsExchangeSchema,
  VisitRecordSchema,
  VisitsExchangeSchema,
} from '../../src/index.js';

const visit = {
  id: '9007199254740993',
  xieId: 'XIE0001',
  fullName: 'Synthetic Student',
  personType: 'student',
  department: 'Computer Engineering',
  year: 2,
  division: 'A',
  entryAt: '2026-12-12T04:30:00.000Z',
  exitAt: '2026-12-12T05:00:00.000Z',
  source: 'scan',
  mode: 'entry_exit',
  autoClosed: false,
} as const;

const query = {
  from: '2026-12-01',
  to: '2026-12-31',
};

const prefix = '2026-12-12T04:30:00';

const targets = [
  {
    name: 'VisitRecordSchema',
    schema: VisitRecordSchema,
    wrap: (record: unknown) => record,
    issuePath: ['exitAt'],
  },
  {
    name: 'VisitsExchangeSchema',
    schema: VisitsExchangeSchema,
    wrap: (record: unknown) => ({
      query,
      response: {
        visits: [record],
        nextCursor: null,
      },
    }),
    issuePath: ['response', 'visits', 0, 'exitAt'],
  },
  {
    name: 'PersonVisitsExchangeSchema',
    schema: PersonVisitsExchangeSchema,
    wrap: (record: unknown) => ({
      params: { xieId: visit.xieId },
      query,
      response: {
        visits: [record],
        nextCursor: null,
      },
    }),
    issuePath: ['response', 'visits', 0, 'exitAt'],
  },
];

const chronologicalCases = [
  { name: 'millisecond forward', entry: '.001', exit: '.002', valid: true },
  { name: 'millisecond backward', entry: '.002', exit: '.001', valid: false },
  { name: 'microsecond forward', entry: '.000100', exit: '.000900', valid: true },
  { name: 'microsecond backward', entry: '.000900', exit: '.000100', valid: false },
  { name: 'nanosecond forward', entry: '.000000001', exit: '.000000002', valid: true },
  { name: 'nanosecond backward', entry: '.000000002', exit: '.000000001', valid: false },
  { name: 'mixed precision forward', entry: '.1', exit: '.100001', valid: true },
  { name: 'mixed precision backward', entry: '.100001', exit: '.1', valid: false },
  { name: 'whole second forward', entry: '', exit: '.000001', valid: true },
  { name: 'whole second backward', entry: '.000001', exit: '', valid: false },
  { name: 'equivalent fractions', entry: '.1', exit: '.100000', valid: true },
  { name: 'equivalent whole second', entry: '', exit: '.000000', valid: true },
  { name: 'identical timestamps', entry: '.123456', exit: '.123456', valid: true },
  {
    name: 'extended precision forward',
    entry: '.123456789001',
    exit: '.123456789002',
    valid: true,
  },
  {
    name: 'extended precision backward',
    entry: '.123456789002',
    exit: '.123456789001',
    valid: false,
  },
  { name: 'leading fractional zeros', entry: '.01', exit: '.001', valid: false },
];

const malformed = [
  { name: 'undefined', value: undefined },
  { name: 'number', value: 0 },
  { name: 'NaN', value: NaN },
  { name: 'Infinity', value: Infinity },
  { name: 'boolean', value: true },
  { name: 'object', value: {} },
  { name: 'empty array', value: [] },
  { name: 'nonempty array', value: [visit.entryAt] },
  { name: 'Date object', value: new Date(visit.entryAt) },
  { name: 'empty string', value: '' },
  { name: 'invalid string', value: 'INVALID' },
  { name: 'missing UTC suffix', value: prefix },
  { name: 'offset timestamp', value: `${prefix}+05:30` },
  { name: 'invalid calendar date', value: '2026-02-30T04:30:00Z' },
  { name: 'invalid fractional component', value: `${prefix}.Z` },
];

for (const target of targets) {
  describe(`${target.name} timestamp precision`, () => {
    it.each(chronologicalCases)('$name', ({ entry, exit, valid }) => {
      const record = {
        ...visit,
        entryAt: `${prefix}${entry}Z`,
        exitAt: `${prefix}${exit}Z`,
      };

      const result = target.schema.safeParse(target.wrap(record));

      expect(result.success).toBe(valid);

      if (!result.success && !valid) {
        expect(result.error.issues).toContainEqual(
          expect.objectContaining({
            code: 'custom',
            path: target.issuePath,
            message: 'Exit must not precede entry',
          }),
        );
      }
    });

    it('accepts chronological visits across midnight', () => {
      const result = target.schema.safeParse(
        target.wrap({
          ...visit,
          entryAt: '2026-12-12T23:59:59.999999Z',
          exitAt: '2026-12-13T00:00:00Z',
        }),
      );

      expect(result.success).toBe(true);
    });

    it('rejects reversed visits across midnight', () => {
      const result = target.schema.safeParse(
        target.wrap({
          ...visit,
          entryAt: '2026-12-13T00:00:00Z',
          exitAt: '2026-12-12T23:59:59.999999Z',
        }),
      );

      expect(result.success).toBe(false);
    });

    it.each(malformed)('rejects malformed $name timestamps without throwing', ({ value }) => {
      const records = [
        { ...visit, entryAt: value },
        { ...visit, exitAt: value },
        { ...visit, entryAt: value, exitAt: value },
      ];

      for (const record of records) {
        const result = target.schema.safeParse(target.wrap(record));

        expect(result.success).toBe(false);

        if (!result.success) {
          expect(result.error.issues.length).toBeGreaterThan(0);
        }
      }
    });

    it('preserves nullable exit timestamps', () => {
      expect(target.schema.safeParse(target.wrap({ ...visit, exitAt: null })).success).toBe(true);
    });

    it('rejects null entry timestamps', () => {
      expect(target.schema.safeParse(target.wrap({ ...visit, entryAt: null })).success).toBe(false);
    });

    it('does not mutate input timestamps', () => {
      const record = {
        ...visit,
        entryAt: `${prefix}.1Z`,
        exitAt: `${prefix}.100000Z`,
      };

      const original = structuredClone(record);

      expect(target.schema.safeParse(target.wrap(record)).success).toBe(true);

      expect(record).toEqual(original);
    });

    it('remains usable after rejecting malformed timestamps', () => {
      expect(target.schema.safeParse(target.wrap({ ...visit, entryAt: [] })).success).toBe(false);

      expect(target.schema.safeParse(target.wrap(visit)).success).toBe(true);
    });
  });
}
