import { describe, expect, it, vi } from 'vitest';

import { verifyRollbackTarget } from '../../../../db/scripts/rollback-guard.js';

describe('Database rollback guard', () => {
  function createClient(rows) {
    return {
      query: vi.fn().mockResolvedValue({ rows }),
    };
  }

  it('accepts the disposable database marker', async () => {
    const client = createClient([{ marker: 'disposable-bootstrap-test' }]);

    await expect(verifyRollbackTarget(client)).resolves.toBeUndefined();
  });

  it('rejects an empty marker table', async () => {
    await expect(verifyRollbackTarget(createClient([]))).rejects.toThrow(
      'Database is not an approved rollback target',
    );
  });

  it('rejects an unexpected marker', async () => {
    await expect(verifyRollbackTarget(createClient([{ marker: 'production' }]))).rejects.toThrow(
      'Database is not an approved rollback target',
    );
  });

  it('rejects multiple marker records', async () => {
    await expect(
      verifyRollbackTarget(
        createClient([{ marker: 'disposable-bootstrap-test' }, { marker: 'unexpected' }]),
      ),
    ).rejects.toThrow('Database is not an approved rollback target');
  });

  it('rejects missing marker information', async () => {
    await expect(verifyRollbackTarget(createClient([{}]))).rejects.toThrow(
      'Database is not an approved rollback target',
    );
  });

  it('fails closed when the marker query fails', async () => {
    const client = {
      query: vi.fn().mockRejectedValue(new Error('Marker table unavailable')),
    };

    await expect(verifyRollbackTarget(client)).rejects.toThrow('Marker table unavailable');
  });
});
