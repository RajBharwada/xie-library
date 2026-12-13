import { describe, expect, it } from 'vitest';

import {
  DURATION_BUCKETS,
  DurationAnalyticsResponseSchema,
  DurationBucketSchema,
  DurationDistributionRowSchema,
  DurationDistributionResponseSchema,
  getDurationBucket,
} from '../../src/analytics/contracts.js';

const distribution = [
  { bucket: 'under_15', visitCount: 5 },
  { bucket: '15_to_30', visitCount: 5 },
  { bucket: '30_to_60', visitCount: 10 },
  { bucket: '60_to_120', visitCount: 25 },
  { bucket: '120_to_240', visitCount: 5 },
  { bucket: '240_plus', visitCount: 0 },
];

const duration = {
  totalVisits: 100,
  entryOnlyVisits: 40,
  completedVisits: 50,
  openVisits: 5,
  autoClosedVisits: 5,
  averageDurationMinutes: 60,
  minimumDurationMinutes: 10,
  maximumDurationMinutes: 120,
};

const validResponse = {
  ...duration,
  distribution,
};

const emptyDistribution = DURATION_BUCKETS.map((bucket) => ({
  bucket,
  visitCount: 0,
}));

const emptyResponse = {
  totalVisits: 0,
  entryOnlyVisits: 0,
  completedVisits: 0,
  openVisits: 0,
  autoClosedVisits: 0,
  averageDurationMinutes: null,
  minimumDurationMinutes: null,
  maximumDurationMinutes: null,
  distribution: emptyDistribution,
};

describe('Duration bucket classification', () => {
  it.each([
    [0, 'under_15'],
    [14.999, 'under_15'],
    [15, '15_to_30'],
    [29.999, '15_to_30'],
    [30, '30_to_60'],
    [59.999, '30_to_60'],
    [60, '60_to_120'],
    [119.999, '60_to_120'],
    [120, '120_to_240'],
    [239.999, '120_to_240'],
    [240, '240_plus'],
    [240.001, '240_plus'],
    [1440, '240_plus'],
  ] as const)('classifies %s minutes as %s', (minutes, expected) => {
    expect(getDurationBucket(minutes)).toBe(expected);
  });

  it.each([-1, -0.001, NaN, Infinity, -Infinity])('rejects invalid duration %s', (minutes) => {
    expect(() => getDurationBucket(minutes)).toThrow(RangeError);
  });

  it.each(DURATION_BUCKETS)('accepts canonical bucket %s', (bucket) => {
    expect(DurationBucketSchema.parse(bucket)).toBe(bucket);
  });

  it.each(['unknown', '', 'UNDER_15', 'under_30'])('rejects invalid bucket %s', (bucket) => {
    expect(DurationBucketSchema.safeParse(bucket).success).toBe(false);
  });
});

describe('Duration distribution rows', () => {
  it.each([0, 1, 100, Number.MAX_SAFE_INTEGER])(
    'accepts safe integer visit count %s',
    (visitCount) => {
      expect(
        DurationDistributionRowSchema.safeParse({
          bucket: 'under_15',
          visitCount,
        }).success,
      ).toBe(true);
    },
  );

  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '10', null, undefined])(
    'rejects invalid visit count %s',
    (visitCount) => {
      expect(
        DurationDistributionRowSchema.safeParse({
          bucket: 'under_15',
          visitCount,
        }).success,
      ).toBe(false);
    },
  );

  it('rejects unknown row fields', () => {
    expect(
      DurationDistributionRowSchema.safeParse({
        bucket: 'under_15',
        visitCount: 1,
        extra: true,
      }).success,
    ).toBe(false);
  });
});

describe('Duration distribution response', () => {
  it('accepts a consistent duration distribution', () => {
    expect(DurationDistributionResponseSchema.parse(validResponse)).toEqual(validResponse);
  });

  it('accepts six zero-count buckets for an empty response', () => {
    expect(DurationDistributionResponseSchema.parse(emptyResponse)).toEqual(emptyResponse);
  });

  it('accepts entry-only visits without measured durations', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...emptyResponse,
        totalVisits: 100,
        entryOnlyVisits: 100,
      }).success,
    ).toBe(true);
  });

  it('accepts open visits without measured durations', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...emptyResponse,
        totalVisits: 100,
        openVisits: 100,
      }).success,
    ).toBe(true);
  });

  it('accepts auto-closed visits without measured durations', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...emptyResponse,
        totalVisits: 100,
        autoClosedVisits: 100,
      }).success,
    ).toBe(true);
  });

  it('accepts a genuine zero-minute completed visit', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...emptyResponse,
        totalVisits: 1,
        completedVisits: 1,
        averageDurationMinutes: 0,
        minimumDurationMinutes: 0,
        maximumDurationMinutes: 0,
        distribution: emptyDistribution.map((row, index) => ({
          ...row,
          visitCount: index === 0 ? 1 : 0,
        })),
      }).success,
    ).toBe(true);
  });

  it('rejects a missing distribution', () => {
    expect(DurationDistributionResponseSchema.safeParse(duration).success).toBe(false);
  });

  it('rejects an empty distribution array', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...emptyResponse,
        distribution: [],
      }).success,
    ).toBe(false);
  });

  it('rejects missing buckets', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        distribution: distribution.slice(0, 5),
      }).success,
    ).toBe(false);
  });

  it('rejects additional buckets', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        distribution: [...distribution, distribution[0]],
      }).success,
    ).toBe(false);
  });

  it('rejects duplicate bucket identities', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        distribution: distribution.map((row, index) =>
          index === 1 ? { ...row, bucket: 'under_15' } : row,
        ),
      }).success,
    ).toBe(false);
  });

  it('rejects incorrectly ordered buckets', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        distribution: [...distribution].reverse(),
      }).success,
    ).toBe(false);
  });

  it.each([4, 6])('rejects a mismatched distribution count of %s', (visitCount) => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        distribution: distribution.map((row, index) =>
          index === 0 ? { ...row, visitCount } : row,
        ),
      }).success,
    ).toBe(false);
  });

  it('rejects nonzero buckets without completed visits', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...emptyResponse,
        distribution: emptyDistribution.map((row, index) => ({
          ...row,
          visitCount: index === 0 ? 1 : 0,
        })),
      }).success,
    ).toBe(false);
  });

  it('rejects a minimum outside the first occupied bucket', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        minimumDurationMinutes: 15,
      }).success,
    ).toBe(false);
  });

  it('rejects a maximum outside the last occupied bucket', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        maximumDurationMinutes: 119.999,
      }).success,
    ).toBe(false);
  });

  it('preserves visit classification consistency', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        totalVisits: 101,
      }).success,
    ).toBe(false);
  });

  it('preserves duration availability validation', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        averageDurationMinutes: null,
      }).success,
    ).toBe(false);
  });

  it('preserves duration ordering validation', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        averageDurationMinutes: 121,
      }).success,
    ).toBe(false);
  });

  it('rejects unknown response fields', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        extra: true,
      }).success,
    ).toBe(false);
  });

  it('preserves the original duration response contract', () => {
    expect(DurationAnalyticsResponseSchema.parse(duration)).toEqual(duration);
  });

  it('reports count reconciliation on the distribution field', () => {
    const result = DurationDistributionResponseSchema.safeParse({
      ...validResponse,
      distribution: emptyDistribution,
    });

    expect(result.success).toBe(false);

    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'custom',
            path: ['distribution'],
            message: 'Duration distribution must equal completed visits',
          }),
        ]),
      );
    }
  });

  it('handles maximum safe integer counts without precision loss', () => {
    const count = Number.MAX_SAFE_INTEGER;

    expect(
      DurationDistributionResponseSchema.safeParse({
        ...emptyResponse,
        totalVisits: count,
        completedVisits: count,
        averageDurationMinutes: 0,
        minimumDurationMinutes: 0,
        maximumDurationMinutes: 0,
        distribution: emptyDistribution.map((row, index) => ({
          ...row,
          visitCount: index === 0 ? count : 0,
        })),
      }).success,
    ).toBe(true);
  });

  it('rejects a distribution sum exceeding safe integer limits', () => {
    const count = Number.MAX_SAFE_INTEGER;

    expect(
      DurationDistributionResponseSchema.safeParse({
        ...emptyResponse,
        totalVisits: count,
        completedVisits: count,
        averageDurationMinutes: 15,
        minimumDurationMinutes: 0,
        maximumDurationMinutes: 15,
        distribution: emptyDistribution.map((row, index) => ({
          ...row,
          visitCount: index === 0 ? count : index === 1 ? 1 : 0,
        })),
      }).success,
    ).toBe(false);
  });
});

describe('Duration distribution malformed response safety', () => {
  const malformedDurations = [-1, -0.001, NaN, Infinity, -Infinity, '10', undefined];

  const durationFields = [
    'minimumDurationMinutes',
    'maximumDurationMinutes',
    'averageDurationMinutes',
  ] as const;

  describe.each(durationFields)('%s validation', (field) => {
    it.each(malformedDurations)('rejects malformed duration %s without throwing', (value) => {
      const response = {
        ...validResponse,
        [field]: value,
      };

      expect(() => DurationDistributionResponseSchema.safeParse(response)).not.toThrow();

      const result = DurationDistributionResponseSchema.safeParse(response);

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: [field],
            }),
          ]),
        );
      }
    });
  });

  const malformedCounts = [
    -1,
    0.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '1',
    null,
    undefined,
  ];

  it.each(malformedCounts)(
    'rejects malformed completed count %s without throwing',
    (completedVisits) => {
      const response = {
        ...validResponse,
        completedVisits,
      };

      expect(() => DurationDistributionResponseSchema.safeParse(response)).not.toThrow();

      const result = DurationDistributionResponseSchema.safeParse(response);

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ['completedVisits'],
            }),
          ]),
        );
      }
    },
  );

  it.each(malformedCounts)(
    'rejects malformed nested bucket count %s without throwing',
    (visitCount) => {
      const response = {
        ...validResponse,
        distribution: distribution.map((row, index) =>
          index === 0 ? { ...row, visitCount } : row,
        ),
      };

      expect(() => DurationDistributionResponseSchema.safeParse(response)).not.toThrow();

      const result = DurationDistributionResponseSchema.safeParse(response);

      expect(result.success).toBe(false);

      if (!result.success) {
        expect(result.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ['distribution', 0, 'visitCount'],
            }),
          ]),
        );
      }
    },
  );

  it('safely rejects multiple simultaneous malformed fields', () => {
    const response = {
      ...validResponse,
      minimumDurationMinutes: -1,
      maximumDurationMinutes: -2,
      completedVisits: -1,
      distribution: distribution.map((row, index) =>
        index === 0 ? { ...row, visitCount: -1 } : row,
      ),
    };

    expect(() => DurationDistributionResponseSchema.safeParse(response)).not.toThrow();

    expect(DurationDistributionResponseSchema.safeParse(response).success).toBe(false);
  });

  it('preserves valid distribution parsing after malformed inputs', () => {
    expect(
      DurationDistributionResponseSchema.safeParse({
        ...validResponse,
        minimumDurationMinutes: -1,
      }).success,
    ).toBe(false);

    expect(DurationDistributionResponseSchema.parse(validResponse)).toEqual(validResponse);
  });
});
