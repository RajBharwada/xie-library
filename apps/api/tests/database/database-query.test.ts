import { describe, expect, it } from 'vitest';

import { createQueryConfig } from '../../src/lib/database/query.js';

describe('Database query configuration', () => {
  it('creates a parameterized extended query', () => {
    expect(createQueryConfig('SELECT $1::text', ['synthetic-value'])).toEqual({
      text: 'SELECT $1::text',
      values: ['synthetic-value'],
      queryMode: 'extended',
    });
  });

  it('uses extended mode without parameters', () => {
    expect(createQueryConfig('SELECT 1')).toEqual({
      text: 'SELECT 1',
      values: [],
      queryMode: 'extended',
    });
  });

  it('copies the supplied parameter array', () => {
    const values = ['original'];

    const config = createQueryConfig('SELECT $1', values);

    expect(config.values).not.toBe(values);

    values[0] = 'modified';

    expect(config.values).toEqual(['original']);
  });

  it('preserves null and numeric parameter values', () => {
    expect(createQueryConfig('SELECT $1, $2, $3', [null, 42, false]).values).toEqual([
      null,
      42,
      false,
    ]);
  });
});
