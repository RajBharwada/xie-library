import { DatabaseError } from '../../src/lib/database/errors.js';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FastifyInstance } from 'fastify';

import { loadEnv } from '../../src/config/env.js';
import { loadDatabaseEnv } from '../../src/config/database-env.js';
import { hashToken } from '../../src/auth/crypto/tokens.js';

import { buildRuntimeApp, type RuntimeDatabase } from '../../src/runtime-app.js';

const env = loadEnv({
  NODE_ENV: 'test',
});

const databaseEnv = loadDatabaseEnv({
  DATABASE_URL: 'postgresql://library_app:synthetic-test-password@127.0.0.1:5432/xie_library',
});

const token = Buffer.alloc(32, 7).toString('base64url');

const deviceId = '11111111-1111-4111-8111-111111111111';

const applications: FastifyInstance[] = [];

function fixture() {
  const initialize = vi.fn().mockResolvedValue(undefined);
  const close = vi.fn().mockResolvedValue(undefined);

  const query = vi.fn().mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT')) {
      return {
        rows: [
          {
            id: deviceId,
            name: 'Runtime synthetic kiosk',
            token_hash: hashToken(token),
            is_active: true,
            last_seen: null,
            created_at: new Date('2026-01-01T00:00:00Z'),
          },
        ],
        rowCount: 1,
      };
    }

    if (sql.includes('UPDATE')) {
      return {
        rows: [],
        rowCount: 1,
      };
    }

    throw new Error('Unexpected synthetic query');
  });

  const transaction = vi
    .fn()
    .mockRejectedValue(new Error('Unexpected synthetic attendance transaction'));

  const database = {
    initialize,
    close,
    query,
    transaction,
  } satisfies RuntimeDatabase;

  const logger = {
    error: vi.fn(),
  };

  const databaseFactory = vi.fn(() => database);

  async function start() {
    const app = await buildRuntimeApp(env, databaseEnv, logger, {
      databaseFactory,
    });

    applications.push(app);

    return app;
  }

  return {
    initialize,
    close,
    query,
    transaction,
    databaseFactory,
    logger,
    start,
  };
}

afterEach(async () => {
  await Promise.all(applications.splice(0).map((app) => app.close()));
});

describe('Application runtime composition', () => {
  it('creates and initializes the configured database', async () => {
    const f = fixture();

    await f.start();

    expect(f.databaseFactory).toHaveBeenCalledExactlyOnceWith(databaseEnv, f.logger);

    expect(f.initialize).toHaveBeenCalledTimes(1);
    expect(f.close).not.toHaveBeenCalled();
  });

  it('does not return the application before initialization completes', async () => {
    const f = fixture();

    let resolve!: () => void;

    const gate = new Promise<void>((done) => {
      resolve = done;
    });

    f.initialize.mockReturnValueOnce(gate);

    let ready = false;

    const startup = f.start().then((app) => {
      ready = true;
      return app;
    });

    try {
      await Promise.resolve();

      expect(ready).toBe(false);
      expect(f.query).not.toHaveBeenCalled();
    } finally {
      resolve();
      await startup;
    }

    expect(ready).toBe(true);
  });

  it('authenticates through the real PostgreSQL repository', async () => {
    const f = fixture();
    const app = await f.start();

    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(200);

    expect(response.json()).toEqual({
      device: {
        deviceId,
        deviceName: 'Runtime synthetic kiosk',
      },
    });

    expect(f.query).toHaveBeenCalledTimes(2);

    expect(f.query).toHaveBeenNthCalledWith(1, expect.stringContaining('WHERE token_hash = $1'), [
      hashToken(token),
    ]);

    expect(f.query).toHaveBeenNthCalledWith(2, expect.stringContaining('AND is_active = TRUE'), [
      deviceId,
      hashToken(token),
      expect.any(Date),
    ]);

    expect(response.body).not.toContain(token);
    expect(response.body).not.toContain(hashToken(token));
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('rejects missing credentials without database queries', async () => {
    const f = fixture();
    const app = await f.start();

    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
    });

    expect(response.statusCode).toBe(401);
    expect(f.query).not.toHaveBeenCalled();
  });

  it('rejects malformed credentials without database queries', async () => {
    const f = fixture();
    const app = await f.start();

    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: 'Bearer invalid',
      },
    });

    expect(response.statusCode).toBe(401);
    expect(f.query).not.toHaveBeenCalled();
  });

  it('closes the database when the application closes', async () => {
    const f = fixture();
    const app = await f.start();

    await app.close();

    expect(f.close).toHaveBeenCalledTimes(1);
  });

  it('closes the database exactly once across repeated shutdown', async () => {
    const f = fixture();
    const app = await f.start();

    await app.close();
    await app.close();

    expect(f.close).toHaveBeenCalledTimes(1);
  });

  it('rejects startup and cleans up failed initialization', async () => {
    const f = fixture();

    const failure = new Error('Synthetic initialization failure');

    f.initialize.mockRejectedValueOnce(failure);

    await expect(f.start()).rejects.toBe(failure);

    expect(f.close).toHaveBeenCalledTimes(1);
    expect(f.query).not.toHaveBeenCalled();
  });

  it('preserves startup failure when cleanup also fails', async () => {
    const f = fixture();

    const failure = new Error('Synthetic initialization failure');

    f.initialize.mockRejectedValueOnce(failure);

    f.close.mockRejectedValueOnce(new Error('Synthetic private cleanup information'));

    await expect(f.start()).rejects.toBe(failure);

    expect(f.close).toHaveBeenCalledTimes(1);

    expect(f.logger.error).toHaveBeenCalledWith(
      { code: 'DATABASE_SHUTDOWN_FAILED' },
      'Database cleanup failed during startup',
    );

    expect(JSON.stringify(f.logger.error.mock.calls)).not.toContain(
      'Synthetic private cleanup information',
    );
  });

  it('sanitizes database failures during authentication', async () => {
    const f = fixture();
    const app = await f.start();

    f.query.mockRejectedValueOnce(new Error('Synthetic private database information'));

    const response = await app.inject({
      method: 'GET',
      url: '/api/kiosk/me',
      headers: {
        authorization: `Bearer ${token}`,
      },
    });

    expect(response.statusCode).toBe(500);

    expect(response.json().error.code).toBe('INTERNAL_SERVER_ERROR');

    expect(response.body).not.toContain('Synthetic private database information');
  });
});

describe('production attendance runtime composition', () => {
  const scan = {
    scanId: '20000000-0000-4000-8000-000000000001',
    barcode: 'XIE12345',
    scannedAt: '2026-12-13T07:00:00.123456Z',
  };

  it('invokes the database transaction for an authenticated scan', async () => {
    const f = fixture();

    f.transaction.mockRejectedValueOnce(new DatabaseError('DATABASE_UNAVAILABLE'));

    const app = await f.start();

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: scan,
    });

    expect(response.statusCode).toBe(503);

    expect(response.json()).toMatchObject({
      error: {
        code: 'SERVICE_UNAVAILABLE',
      },
    });

    expect(f.query).toHaveBeenCalledTimes(2);

    expect(f.transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
  });

  it('does not enter a transaction without authentication', async () => {
    const f = fixture();
    const app = await f.start();

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      payload: scan,
    });

    expect(response.statusCode).toBe(401);
    expect(f.query).not.toHaveBeenCalled();
    expect(f.transaction).not.toHaveBeenCalled();
  });

  it('does not enter a transaction for malformed scan data', async () => {
    const f = fixture();
    const app = await f.start();

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: {
        ...scan,
        deviceId,
      },
    });

    expect(response.statusCode).toBe(400);
    expect(f.transaction).not.toHaveBeenCalled();
  });

  it('does not repeat a transaction with an uncertain commit', async () => {
    const f = fixture();

    f.transaction.mockRejectedValueOnce(new DatabaseError('DATABASE_COMMIT_UNKNOWN'));

    const app = await f.start();

    const response = await app.inject({
      method: 'POST',
      url: '/api/kiosk/scan',
      headers: {
        authorization: `Bearer ${token}`,
      },
      payload: scan,
    });

    expect(response.statusCode).toBe(503);
    expect(f.transaction).toHaveBeenCalledTimes(1);
  });
});
