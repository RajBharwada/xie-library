import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';

const { Client } = pg;

// 1. Environment validation

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString);
assert.equal(process.env.DB_INTEGRATION_TEST, 'schema-test');

const url = new URL(connectionString);

assert.equal(url.username, 'library_app');
assert.equal(url.hostname, 'postgres');
assert.equal(url.pathname, '/xie_library');

// 2. Synthetic fixtures

const PERSON_A = 'TEST-INTEGRATION-KIOSK-001';
const PERSON_B = 'TEST-INTEGRATION-KIOSK-002';

const DEVICE_A = '00000000-0000-4000-8000-000000002001';
const DEVICE_B = '00000000-0000-4000-8000-000000002002';

const clients = [];

let passed = 0;

function pass(message) {
  passed += 1;
  console.log(`PASS: ${message}`);
}

// 3. Independent restricted connections

async function connect(name) {
  const client = new Client({
    connectionString,
    application_name: `xie-integration-kiosk-${name}`,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
    lock_timeout: 10000,
    idle_in_transaction_session_timeout: 30000,
  });

  clients.push(client);

  await client.connect();

  const result = await client.query(`
    SELECT
      current_user AS role,
      session_user AS session_role,
      current_database() AS database
  `);

  assert.equal(result.rows[0].role, 'library_app');
  assert.equal(result.rows[0].session_role, 'library_app');
  assert.equal(result.rows[0].database, 'xie_library');

  return client;
}

// 4. Transaction helper

async function transaction(client, operation) {
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');

  try {
    const result = await operation();

    await client.query('COMMIT');

    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

// 5. Advisory locking

function requestKey(deviceId, scanId) {
  return JSON.stringify(['xie-library:kiosk:request:v1', deviceId, scanId]);
}

function personKey(xieId) {
  return JSON.stringify(['xie-library:kiosk:person:v1', xieId]);
}

async function lock(client, key) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))', [key]);
}

async function tryLock(client, key) {
  const result = await client.query(
    `
      SELECT pg_try_advisory_xact_lock(
        hashtextextended($1::text, 0)
      ) AS acquired
    `,
    [key],
  );

  return result.rows[0].acquired;
}

// 6. Synthetic request generation

function createScan(deviceId = DEVICE_A, barcode = PERSON_A, scannedAt = new Date().toISOString()) {
  return {
    deviceId,
    scanId: randomUUID(),
    barcode,
    scannedAt,
  };
}

function fingerprint(scan) {
  return createHash('sha256')
    .update(JSON.stringify(['xie-library:kiosk:payload:v1', scan.barcode, scan.scannedAt]))
    .digest('hex');
}

// 7. Reference database transaction
//
// This is NOT the production attendance decision engine.
// It tests idempotent entry persistence and database locking.

async function processScan(client, scan, { failAfterVisit = false, invalidResponse = false } = {}) {
  return transaction(client, async () => {
    const device = await client.query(
      `
        SELECT id, is_active
        FROM public.kiosk_devices
        WHERE id = $1
        FOR SHARE
      `,
      [scan.deviceId],
    );

    if (!device.rows[0]?.is_active) {
      return {
        status: 403,
        response: { error: 'DEVICE_INACTIVE' },
      };
    }

    await lock(client, requestKey(scan.deviceId, scan.scanId));

    const hash = fingerprint(scan);

    const existing = await client.query(
      `
        SELECT request_hash, http_status, response
        FROM public.kiosk_scan_requests
        WHERE device_id = $1
          AND scan_id = $2
      `,
      [scan.deviceId, scan.scanId],
    );

    if (existing.rowCount === 1) {
      const record = existing.rows[0];

      if (record.request_hash !== hash) {
        return {
          status: 409,
          response: { error: 'SCAN_ID_CONFLICT' },
        };
      }

      return {
        status: record.http_status,
        response: record.response,
      };
    }

    await lock(client, personKey(scan.barcode));

    const people = await client.query(
      `
        SELECT
          xie_id,
          person_type,
          full_name,
          department,
          year,
          division,
          is_active
        FROM public.people
        WHERE xie_id = $1
        FOR SHARE
      `,
      [scan.barcode],
    );

    const person = people.rows[0];

    let response;

    if (!person) {
      response = {
        outcome: 'INVALID_ID',
        scannedAt: scan.scannedAt,
      };
    } else if (!person.is_active) {
      response = {
        outcome: 'INACTIVE_ID',
        scannedAt: scan.scannedAt,
        person: {
          firstName: person.full_name.split(' ')[0],
          department: person.department,
        },
      };
    } else {
      await client.query(
        `
          INSERT INTO public.visits (
            xie_id,
            entry_at,
            mode,
            source,
            person_type,
            department,
            year,
            division
          )
          VALUES (
            $1, $2, 'entry_only', 'scan',
            $3, $4, $5, $6
          )
        `,
        [
          person.xie_id,
          scan.scannedAt,
          person.person_type,
          person.department,
          person.year,
          person.division,
        ],
      );

      if (failAfterVisit) {
        throw new Error('Synthetic transaction failure');
      }

      response = {
        outcome: 'WELCOME',
        attendanceAction: 'ENTRY',
        scannedAt: scan.scannedAt,
        person: {
          firstName: person.full_name.split(' ')[0],
          department: person.department,
        },
      };
    }

    // Persist the attendance result in the same transaction.
    // An invalid response deliberately triggers a constraint
    // failure during the atomicity test.

    await client.query(
      `
        INSERT INTO public.kiosk_scan_requests (
          device_id,
          scan_id,
          request_hash,
          scanned_at,
          received_at,
          processed_at,
          http_status,
          response
        )
        VALUES (
          $1, $2, $3, $4,
          CURRENT_TIMESTAMP,
          clock_timestamp(),
          200,
          $5::jsonb
        )
      `,
      [
        scan.deviceId,
        scan.scanId,
        hash,
        scan.scannedAt,
        JSON.stringify(invalidResponse ? [] : response),
      ],
    );

    return {
      status: 200,
      response,
    };
  });
}

// 8. Database state helpers

async function visitCount(client, xieId) {
  const result = await client.query(
    `
      SELECT COUNT(*)::integer AS count
      FROM public.visits
      WHERE xie_id = $1
    `,
    [xieId],
  );

  return result.rows[0].count;
}

async function requestCount(client, scan) {
  const result = await client.query(
    `
      SELECT COUNT(*)::integer AS count
      FROM public.kiosk_scan_requests
      WHERE device_id = $1
        AND scan_id = $2
    `,
    [scan.deviceId, scan.scanId],
  );

  return result.rows[0].count;
}

async function readSettings(client) {
  const result = await client.query(`
    SELECT key, value
    FROM public.settings
    ORDER BY key
  `);

  return result.rows;
}

// 9. Integration test suite

async function main() {
  const a = await connect('a');
  const b = await connect('b');
  const c = await connect('c');

  const initialSettings = await readSettings(a);

  // Test 1: Independent connections

  const identities = await Promise.all(
    clients.map((client) => client.query('SELECT pg_backend_pid() AS pid')),
  );

  assert.equal(new Set(identities.map((result) => result.rows[0].pid)).size, 3);

  pass('Three independent restricted connections');

  // Test 2: Fixture cleanliness

  assert.equal(await visitCount(a, PERSON_A), 0);
  assert.equal(await visitCount(a, PERSON_B), 0);

  pass('Synthetic attendance fixtures initially clean');

  // Test 3: Concurrent identical requests

  const scan = createScan();

  const results = await Promise.all(clients.map((client) => processScan(client, scan)));

  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(results[1], results[2]);

  assert.equal(results[0].status, 200);
  assert.equal(results[0].response.outcome, 'WELCOME');

  pass('Concurrent identical requests return identical responses');

  // Test 4: Exactly one attendance operation

  assert.equal(await visitCount(b, PERSON_A), 1);
  assert.equal(await requestCount(c, scan), 1);

  pass('Exactly one visit and one idempotency record persisted');

  // Test 5: Request replay

  assert.deepEqual(await processScan(b, scan), results[0]);

  assert.equal(await visitCount(a, PERSON_A), 1);

  pass('Request replay does not create another visit');

  // Test 6: Conflicting payload

  const conflict = await processScan(c, {
    ...scan,
    barcode: PERSON_B,
  });

  assert.equal(conflict.status, 409);
  assert.equal(await visitCount(a, PERSON_B), 0);

  pass('Same scan identity with different payload rejected');

  // Test 7: Original response preserved

  assert.deepEqual(await processScan(a, scan), results[0]);

  pass('Conflicting request cannot replace stored response');

  // Test 8: Device-scoped request identity

  const otherDeviceScan = {
    ...scan,
    deviceId: DEVICE_B,
    barcode: PERSON_B,
  };

  const otherResult = await processScan(b, otherDeviceScan);

  assert.equal(otherResult.status, 200);
  assert.equal(otherResult.response.outcome, 'WELCOME');

  assert.equal(await requestCount(a, scan), 1);
  assert.equal(await requestCount(a, otherDeviceScan), 1);

  pass('Same scan ID on another device has independent identity');

  // Test 9: Person-level lock exclusion

  await a.query('BEGIN');
  await b.query('BEGIN');

  try {
    await lock(a, personKey(PERSON_A));

    assert.equal(await tryLock(b, personKey(PERSON_A)), false);

    pass('Competing transaction cannot acquire held person lock');

    // Test 10: Unrelated people remain independent

    assert.equal(await tryLock(b, personKey(PERSON_B)), true);

    pass('Unrelated person can be locked independently');
  } finally {
    await a.query('ROLLBACK');
    await b.query('ROLLBACK');
  }

  // Test 11: Lock release

  await transaction(c, async () => {
    assert.equal(await tryLock(c, personKey(PERSON_A)), true);
  });

  pass('Person lock released after rollback');

  // Test 12: Unknown person

  const unknown = createScan(DEVICE_A, 'TEST-INTEGRATION-KIOSK-UNKNOWN');

  const unknownResult = await processScan(a, unknown);

  assert.equal(unknownResult.response.outcome, 'INVALID_ID');
  assert.equal(await requestCount(b, unknown), 1);

  pass('Unknown person rejected with stored terminal result');

  // Test 13: Unknown-person replay

  assert.deepEqual(await processScan(c, unknown), unknownResult);

  pass('Unknown-person request replay returns stored result');

  // Test 14: Inactive person

  await a.query('UPDATE public.people SET is_active = false WHERE xie_id = $1', [PERSON_B]);

  try {
    const inactive = createScan(DEVICE_A, PERSON_B);
    const result = await processScan(b, inactive);

    assert.equal(result.response.outcome, 'INACTIVE_ID');
    assert.equal(await visitCount(c, PERSON_B), 1);

    pass('Inactive person cannot create attendance');
  } finally {
    await a.query('UPDATE public.people SET is_active = true WHERE xie_id = $1', [PERSON_B]);
  }

  // Test 15: Inactive device

  await a.query('UPDATE public.kiosk_devices SET is_active = false WHERE id = $1', [DEVICE_B]);

  try {
    const inactive = createScan(DEVICE_B, PERSON_A);
    const result = await processScan(b, inactive);

    assert.equal(result.status, 403);
    assert.equal(await requestCount(c, inactive), 0);

    pass('Inactive device rejected without storing authorization failure');

    // Test 16: Revoked device cannot replay old response

    assert.equal((await processScan(b, otherDeviceScan)).status, 403);

    pass('Inactive device cannot replay a previously stored response');
  } finally {
    await a.query('UPDATE public.kiosk_devices SET is_active = true WHERE id = $1', [DEVICE_B]);
  }

  // Test 17: Failure after attendance insertion

  const rollbackScan = createScan();
  const beforeRollback = await visitCount(a, PERSON_A);

  await assert.rejects(
    processScan(b, rollbackScan, {
      failAfterVisit: true,
    }),
    /Synthetic transaction failure/,
  );

  assert.equal(await visitCount(c, PERSON_A), beforeRollback);

  assert.equal(await requestCount(c, rollbackScan), 0);

  pass('Failure after attendance insertion rolls back entire transaction');

  // Test 18: Retry after failure

  assert.equal((await processScan(c, rollbackScan)).status, 200);

  assert.equal(await visitCount(a, PERSON_A), beforeRollback + 1);

  assert.equal(await requestCount(a, rollbackScan), 1);

  pass('Failed request can be retried successfully');

  // Test 19: Database constraint failure

  const invalidScan = createScan();
  const beforeInvalid = await visitCount(a, PERSON_A);

  await assert.rejects(
    processScan(b, invalidScan, {
      invalidResponse: true,
    }),
    { code: '23514' },
  );

  assert.equal(await visitCount(c, PERSON_A), beforeInvalid);

  assert.equal(await requestCount(c, invalidScan), 0);

  pass('Idempotency constraint failure rolls back attendance insertion');

  // Test 20: Recovery after database constraint failure

  assert.equal((await processScan(c, invalidScan)).status, 200);

  assert.equal(await visitCount(a, PERSON_A), beforeInvalid + 1);

  pass('Request succeeds after constraint failure is removed');

  // Test 21: Historical snapshots

  await a.query(
    `
      UPDATE public.people
      SET department = 'Synthetic Changed Department'
      WHERE xie_id = $1
    `,
    [PERSON_A],
  );

  try {
    const snapshots = await b.query(
      `
        SELECT DISTINCT department
        FROM public.visits
        WHERE xie_id = $1
      `,
      [PERSON_A],
    );

    assert.deepEqual(snapshots.rows, [{ department: 'Computer Engineering' }]);

    pass('Historical department snapshots remain unchanged');
  } finally {
    await a.query(
      `
        UPDATE public.people
        SET department = 'Computer Engineering'
        WHERE xie_id = $1
      `,
      [PERSON_A],
    );
  }

  // Test 22: Stored response immutability

  await assert.rejects(
    a.query(
      `
        UPDATE public.kiosk_scan_requests
        SET response = '{}'::jsonb
        WHERE device_id = $1
          AND scan_id = $2
      `,
      [scan.deviceId, scan.scanId],
    ),
    { code: '42501' },
  );

  pass('Application role cannot overwrite stored response');

  // Test 23: Attendance deletion denied

  await assert.rejects(b.query('DELETE FROM public.visits WHERE xie_id = $1', [PERSON_A]), {
    code: '42501',
  });

  pass('Application role cannot delete attendance history');

  // Test 24: Original entry timestamp immutable

  await assert.rejects(
    c.query(
      `
        UPDATE public.visits
        SET entry_at = clock_timestamp()
        WHERE xie_id = $1
      `,
      [PERSON_A],
    ),
    { code: '42501' },
  );

  pass('Application role cannot modify original entry timestamps');

  // Test 25: Settings preservation

  assert.deepEqual(await readSettings(a), initialSettings);

  pass('Attendance settings remain unchanged');

  console.log(`TOTAL KIOSK CONCURRENCY ASSERTIONS: ${passed}`);
}

// 10. Execution and connection cleanup

try {
  await main();
} catch (error) {
  console.error('Kiosk integration test failed:', error.name, error.code ?? '');

  if (error instanceof assert.AssertionError) {
    console.error(error.message);
  }

  process.exitCode = 1;
} finally {
  await Promise.allSettled(clients.map((client) => client.query('ROLLBACK')));

  const closed = await Promise.allSettled(clients.map((client) => client.end()));

  if (closed.some((result) => result.status === 'rejected')) {
    console.error('Database connection cleanup failed');
    process.exitCode = 1;
  }
}

if (!process.exitCode) {
  console.log('KIOSK CONCURRENCY TESTS: PASS');
}
