import { describe, expect, it } from 'vitest';

import {
  PersonIdentifierSchema,
  RequestIdSchema,
  UuidSchema,
  VisitIdSchema,
  XieIdSchema,
} from '../../src/common/identifiers.js';

describe('Shared identifier contracts', () => {
  const uuidV4 = '550e8400-e29b-41d4-a716-446655440000';

  const uuidV1 = '550e8400-e29b-11d4-a716-446655440000';

  it('accepts a valid UUID', () => {
    expect(UuidSchema.safeParse(uuidV4).success).toBe(true);
  });

  it('accepts UUID v4 request identifiers', () => {
    expect(RequestIdSchema.safeParse(uuidV4).success).toBe(true);
  });

  it('rejects non-v4 request identifiers', () => {
    expect(RequestIdSchema.safeParse(uuidV1).success).toBe(false);
  });

  it('rejects malformed request identifiers', () => {
    expect(RequestIdSchema.safeParse('invalid').success).toBe(false);
  });

  it('trims institutional identifiers', () => {
    expect(XieIdSchema.parse('  XIE001  ')).toBe('XIE001');
  });

  it('preserves identifier case', () => {
    expect(XieIdSchema.parse('xIe001')).toBe('xIe001');
  });

  it('preserves leading zeros', () => {
    expect(PersonIdentifierSchema.parse('000123')).toBe('000123');
  });

  it('rejects whitespace-only identifiers', () => {
    expect(XieIdSchema.safeParse('   ').success).toBe(false);
  });

  it('accepts identifiers at the length boundary', () => {
    expect(XieIdSchema.safeParse('A'.repeat(128)).success).toBe(true);
  });

  it('rejects oversized identifiers', () => {
    expect(XieIdSchema.safeParse('A'.repeat(129)).success).toBe(false);
  });

  it('rejects numeric identifier inputs', () => {
    expect(XieIdSchema.safeParse(123).success).toBe(false);
  });

  it.each(['1', '1000', '9007199254740993', '9223372036854775807'])(
    'accepts visit ID %s without precision loss',
    (value) => {
      expect(VisitIdSchema.parse(value)).toBe(value);
    },
  );

  it.each([
    '',
    '0',
    '-1',
    '01',
    '1.5',
    '1e3',
    ' 123 ',
    '9223372036854775808',
    '99999999999999999999',
    123,
    null,
  ])('rejects invalid visit ID %s', (value) => {
    expect(VisitIdSchema.safeParse(value).success).toBe(false);
  });
});
