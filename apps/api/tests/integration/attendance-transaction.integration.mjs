import { runAttendanceTransactionChecks } from './attendance-transaction-checks.mjs';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

const { Client } = pg;

assert.equal(process.env.DB_INTEGRATION_TEST, 'schema-test');
assert.equal(process.env.NODE_ENV, 'test');

const databaseUrl = process.env.DATABASE_URL;

assert(databaseUrl);

const parsedUrl = new URL(databaseUrl);

assert.equal(parsedUrl.username, 'library_app');
assert.equal(parsedUrl.hostname, 'postgres');
assert.equal(parsedUrl.pathname, '/xie_library');

const token = () => randomBytes(32).toString('base64url');

const hash = (value) => createHash('sha256').update(value, 'utf8').digest('hex');

function fixtureId(name) {
  const value = process.env[name];

  assert(
    typeof value === 'string' &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value),
  );

  return value;
}

const deviceA = {
  id: fixtureId('XIE_FIXTURE_A_ID'),
  name: 'Integration Kiosk A',
  credential: token(),
};

const deviceB = {
  id: fixtureId('XIE_FIXTURE_B_ID'),
  name: 'Integration Kiosk B',
  credential: token(),
};

assert.notEqual(deviceA.id, deviceB.id);

const client = new Client({
  connectionString: databaseUrl,
  connectionTimeoutMillis: 5000,
  statement_timeout: 5000,
  application_name: 'xie-kiosk-http-integration',
});

let server;
let checks = 0;
let serverExited = false;
let serverExitCode = null;
let serverExitSignal = null;
let serverSpawnFailed = false;

const origin = 'http://127.0.0.1:3107';

function pass(message) {
  checks++;
  console.log(`PASS ${checks}: ${message}`);
}

async function request(path, authorization) {
  const headers = {};

  if (authorization !== undefined) {
    headers.authorization = authorization;
  }

  const response = await fetch(`${origin}${path}`, {
    headers,
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  });

  const body = await response.json();

  return {
    status: response.status,
    headers: response.headers,
    body,
  };
}

async function expectUnauthorized(authorization) {
  const result = await request('/api/kiosk/me', authorization);

  assert.equal(result.status, 401);
  assert.equal(result.headers.get('cache-control'), 'no-store');
}

async function expectDevice(device, credential = device.credential) {
  const result = await request('/api/kiosk/me', `Bearer ${credential}`);

  assert.equal(result.status, 200);

  assert.deepEqual(result.body, {
    device: {
      deviceId: device.id,
      deviceName: device.name,
    },
  });

  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.headers.get('pragma'), 'no-cache');

  return result;
}

async function insertDevice(device) {
  const result = await client.query(
    `INSERT INTO public.kiosk_devices
       (id, name, token_hash, is_active)
     VALUES ($1, $2, $3, TRUE)`,
    [device.id, device.name, hash(device.credential)],
  );

  assert.equal(result.rowCount, 1);
}

async function waitForServer() {
  const deadline = Date.now() + 20000;

  while (Date.now() < deadline) {
    if (serverSpawnFailed) {
      throw new Error('API_PROCESS_SPAWN_FAILED');
    }

    if (serverExited) {
      throw new Error('API_PROCESS_EXITED_BEFORE_READINESS');
    }

    try {
      const result = await request('/api/health');

      if (result.status === 200) return;
    } catch {
      // Startup is bounded by the deadline.
    }

    await delay(200);
  }

  throw new Error('API startup deadline exceeded');
}

try {
  await client.connect();

  const identity = await client.query(
    'SELECT current_user AS role, current_database() AS database',
  );

  assert.deepEqual(identity.rows, [{ role: 'library_app', database: 'xie_library' }]);

  pass('Actual restricted PostgreSQL identity');

  const baseline = await client.query('SELECT count(*)::int AS count FROM public.kiosk_devices');

  assert.equal(baseline.rows[0].count, 0);

  // The host must know the fixture IDs for exact cleanup.
  console.log(`FIXTURE_A_ID=${deviceA.id}`);
  console.log(`FIXTURE_B_ID=${deviceB.id}`);

  await insertDevice(deviceA);
  await insertDevice(deviceB);

  pass('Synthetic devices inserted using restricted application role');

  server = spawn(process.execPath, ['/app/apps/api/dist/server.js'], {
    cwd: '/app',
    env: {
      ...process.env,
      API_HOST: '127.0.0.1',
      API_PORT: '3107',
      APP_ORIGIN: origin,
      TZ: 'Asia/Kolkata',
      LOG_LEVEL: 'silent',
    },
    stdio: 'ignore',
    shell: false,
  });

  server.on('error', () => {
    serverSpawnFailed = true;
  });

  server.on('exit', (code, signal) => {
    serverExited = true;
    serverExitCode = code;
    serverExitSignal = signal;
  });

  await waitForServer();

  pass('Compiled production API started');

  await expectUnauthorized(undefined);
  pass('Missing credential rejected');

  await expectUnauthorized('Bearer malformed');
  pass('Malformed credential rejected');

  await expectUnauthorized(`Bearer ${token()}`);
  pass('Unknown credential rejected');

  await expectDevice(deviceA);
  pass('Valid credential returns canonical device identity');

  await expectDevice(deviceB);
  pass('Second device receives its own identity');

  const seen = await client.query(
    `SELECT last_seen IS NOT NULL AS seen
       FROM public.kiosk_devices
      WHERE id = $1`,
    [deviceA.id],
  );

  assert.equal(seen.rows[0].seen, true);
  pass('Successful authentication updates last_seen');

  const rotatedCredential = token();

  const rotated = await client.query(
    `UPDATE public.kiosk_devices
        SET token_hash = $2
      WHERE id = $1`,
    [deviceA.id, hash(rotatedCredential)],
  );

  assert.equal(rotated.rowCount, 1);

  await expectUnauthorized(`Bearer ${deviceA.credential}`);
  pass('Previous credential rejected after rotation');

  await expectDevice(deviceA, rotatedCredential);
  pass('Rotated credential preserves stable device identity');

  await expectDevice(deviceB);
  pass('Rotation does not affect another device');

  const revoked = await client.query(
    `UPDATE public.kiosk_devices
        SET is_active = FALSE
      WHERE id = $1`,
    [deviceA.id],
  );

  assert.equal(revoked.rowCount, 1);

  await expectUnauthorized(`Bearer ${rotatedCredential}`);
  pass('Inactive device rejected');

  await expectDevice(deviceB);
  pass('Revocation does not affect another device');

  const reactivated = await client.query(
    `UPDATE public.kiosk_devices
        SET is_active = TRUE
      WHERE id = $1`,
    [deviceA.id],
  );

  assert.equal(reactivated.rowCount, 1);

  await expectDevice(deviceA, rotatedCredential);
  pass('Reactivated device authenticates successfully');

  const health = await request('/api/health', `Bearer ${token()}`);

  assert.equal(health.status, 200);
  pass('Public health endpoint remains isolated from kiosk authentication');

  {
    async function scanRequest(device, payload, credential = device.credential) {
      const response = await fetch(`${origin}/api/kiosk/scan`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${credential}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      });

      assert.equal(response.headers.get('cache-control'), 'no-store');

      return {
        status: response.status,
        body: await response.json(),
      };
    }

    async function storedRequests(deviceId, scanId) {
      const result = await client.query(
        `SELECT request_hash, http_status, response
         FROM public.kiosk_scan_requests
        WHERE device_id = $1
          AND scan_id = $2`,
        [deviceId, scanId],
      );

      return result.rows;
    }

    const scan = {
      scanId: randomUUID(),
      barcode: 'XIE-LIVE-MISSING',
      scannedAt: new Date().toISOString(),
    };

    const expected = {
      outcome: 'INVALID_ID',
      scannedAt: scan.scannedAt,
    };

    const baseline = await client.query(
      `SELECT
       (SELECT count(*)::int FROM public.people) AS people,
       (SELECT count(*)::int FROM public.visits) AS visits,
       (SELECT count(*)::int FROM public.kiosk_scan_requests) AS requests`,
    );

    assert.deepEqual(baseline.rows, [{ people: 0, visits: 0, requests: 0 }]);

    const unauthorized = await scanRequest(deviceA, scan);

    assert.equal(unauthorized.status, 401);
    assert.equal((await storedRequests(deviceA.id, scan.scanId)).length, 0);

    pass('Rotated credential cannot create an attendance request');

    const first = await scanRequest(deviceA, scan, rotatedCredential);

    assert.equal(first.status, 200);
    assert.deepEqual(first.body, expected);

    const persisted = await storedRequests(deviceA.id, scan.scanId);

    assert.equal(persisted.length, 1);
    assert.equal(persisted[0].http_status, 200);
    assert.deepEqual(persisted[0].response, expected);
    assert.match(persisted[0].request_hash, /^[a-f0-9]{64}$/);

    pass('Invalid identifier response committed to PostgreSQL');

    const replay = await scanRequest(deviceA, scan, rotatedCredential);

    assert.deepEqual(replay, first);
    assert.deepEqual(await storedRequests(deviceA.id, scan.scanId), persisted);

    pass('Identical scan replay preserves the stored response');

    const conflict = await scanRequest(
      deviceA,
      { ...scan, barcode: 'XIE-LIVE-OTHER' },
      rotatedCredential,
    );

    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error.code, 'IDEMPOTENCY_CONFLICT');

    assert.deepEqual(await storedRequests(deviceA.id, scan.scanId), persisted);

    pass('Conflicting payload cannot replace the original scan');

    const isolated = await scanRequest(deviceB, scan);

    assert.equal(isolated.status, 200);
    assert.deepEqual(isolated.body, expected);

    assert.equal((await storedRequests(deviceB.id, scan.scanId)).length, 1);

    pass('Identical scan IDs are isolated by device ownership');

    const concurrentScan = {
      ...scan,
      scanId: randomUUID(),
    };

    const concurrent = await Promise.all(
      Array.from({ length: 6 }, () => scanRequest(deviceA, concurrentScan, rotatedCredential)),
    );

    for (const result of concurrent) {
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, expected);
    }

    assert.equal((await storedRequests(deviceA.id, concurrentScan.scanId)).length, 1);

    pass('Concurrent identical scans produce exactly one persisted record');

    const replacementCredential = token();

    const replacement = await client.query(
      `UPDATE public.kiosk_devices
        SET token_hash = $2
      WHERE id = $1`,
      [deviceA.id, hash(replacementCredential)],
    );

    assert.equal(replacement.rowCount, 1);

    assert.equal((await scanRequest(deviceA, scan, rotatedCredential)).status, 401);

    assert.deepEqual(await scanRequest(deviceA, scan, replacementCredential), first);

    pass('Credential replacement preserves device-scoped replay');

    const invalid = await scanRequest(
      deviceA,
      { ...scan, deviceId: deviceB.id },
      replacementCredential,
    );

    assert.equal(invalid.status, 400);

    pass('Client-supplied device ownership is rejected');

    const finalCounts = await client.query(
      `SELECT
       (SELECT count(*)::int FROM public.visits) AS visits,
       (SELECT count(*)::int FROM public.kiosk_scan_requests) AS requests`,
    );

    assert.deepEqual(finalCounts.rows, [{ visits: 0, requests: 3 }]);

    pass('Rejected identifiers never create attendance visits');

    await runAttendanceTransactionChecks({
      client,
      deviceId: deviceA.id,
      credential: replacementCredential,
      secondDeviceId: deviceB.id,
      secondCredential: deviceB.credential,
      pass,
    });
  }

  assert.equal(checks, 37);

  console.log('37 LIVE ATTENDANCE INTEGRATION CHECKS PASSED');
} catch (error) {
  console.error('LIVE KIOSK HTTP INTEGRATION FAILED');
  console.error(`FAILED_AFTER_CHECK=${checks}`);
  console.error(`API_PROCESS_EXITED=${serverExited}`);
  console.error(`API_PROCESS_SPAWN_FAILED=${serverSpawnFailed}`);
  console.error(`API_PROCESS_EXIT_CODE=${serverExitCode}`);
  console.error(`API_PROCESS_EXIT_SIGNAL=${serverExitSignal}`);

  if (error instanceof Error) {
    const safeMessages = new Set([
      'API_PROCESS_SPAWN_FAILED',
      'API_PROCESS_EXITED_BEFORE_READINESS',
      'API startup deadline exceeded',
    ]);

    console.error(
      `FAILURE_CATEGORY=${safeMessages.has(error.message) ? error.message : 'HTTP_OR_DATABASE_ASSERTION_FAILED'}`,
    );
  }
  process.exitCode = 1;
} finally {
  try {
    if (server && !serverExited && !serverSpawnFailed) {
      const exited = once(server, 'exit');

      server.kill('SIGTERM');

      const result = await Promise.race([
        exited.then(() => true),
        delay(15000, false, { ref: false }),
      ]);

      if (!result) {
        server.kill('SIGKILL');
        await exited;
        process.exitCode = 1;
      }

      if (serverExitCode !== 0 || serverExitSignal !== null) {
        console.error('API_GRACEFUL_SHUTDOWN_FAILED');
        process.exitCode = 1;
      } else {
        console.log('API_GRACEFUL_SHUTDOWN_PASSED');
      }
    }
  } finally {
    await client.end();
  }
}

if (!process.exitCode) {
  console.log('LIVE KIOSK HTTP EXECUTION COMPLETED');
}
