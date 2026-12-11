import assert from 'node:assert/strict';
import { randomUUID, randomBytes, timingSafeEqual } from 'node:crypto';
import pg from 'pg';

const { Client } = pg;

// ============================================================
// 1. Environment validation
// ============================================================

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString, 'DATABASE_URL is required');

assert.equal(
  process.env.DB_INTEGRATION_TEST,
  'schema-test',
  'Explicit integration-test authorization required',
);

const url = new URL(connectionString);

assert.equal(url.username, 'library_app');
assert.equal(url.hostname, 'postgres');
assert.equal(url.pathname, '/xie_library');

// ============================================================
// 2. Synthetic fixture configuration
// ============================================================

const STAFF_ID = '00000000-0000-4000-8000-000000001001';

const EMAIL = 'integration.otp@xavier.ac.in';

const VALID_HASH = randomBytes(32).toString('hex');

const INVALID_HASH = randomBytes(32).toString('hex');

const MAX_ATTEMPTS = 5;

const clients = [];

let passed = 0;

function pass(message) {
  passed += 1;
  console.log(`PASS: ${message}`);
}

// ============================================================
// 3. Independent database connections
// ============================================================

async function connect(name) {
  const client = new Client({
    connectionString,
    application_name: `xie-integration-otp-${name}`,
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

// ============================================================
// 4. OTP fixture issuance
// ============================================================

async function issueOtp(client, { hash = VALID_HASH, expired = false, invalidated = false } = {}) {
  const issuanceId = randomUUID();

  await client.query('BEGIN');

  try {
    await client.query(
      `
        DELETE FROM public.login_otps
        WHERE email = $1
          AND staff_id = $2
      `,
      [EMAIL, STAFF_ID],
    );

    await client.query(
      `
        INSERT INTO public.login_otps (
          email,
          issuance_id,
          staff_id,
          code_hash,
          issued_at,
          expires_at,
          cooldown_until,
          attempts,
          used,
          invalidated_at
        )
        SELECT
          $1,
          $2,
          $3,
          $4,
          issued_at,
          issued_at + INTERVAL '10 minutes',
          issued_at + INTERVAL '60 seconds',
          0,
          false,
          CASE
            WHEN $6::boolean THEN clock_timestamp()
            ELSE NULL
          END
        FROM (
          SELECT
            CASE
              WHEN $5::boolean
                THEN clock_timestamp() - INTERVAL '20 minutes'
              ELSE clock_timestamp()
            END AS issued_at
        ) AS fixture
      `,
      [EMAIL, issuanceId, STAFF_ID, hash, expired, invalidated],
    );

    await client.query('COMMIT');

    return issuanceId;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

// ============================================================
// 5. Read OTP state
// ============================================================

async function readOtp(client) {
  const result = await client.query(
    `
      SELECT
        issuance_id,
        staff_id,
        attempts,
        used,
        invalidated_at
      FROM public.login_otps
      WHERE email = $1
    `,
    [EMAIL],
  );

  assert.equal(result.rowCount, 1);

  return result.rows[0];
}

// ============================================================
// 6. Reference transactional OTP consumption
// ============================================================

async function consumeOtp(client, candidateHash, { staffId = STAFF_ID, rollback = false } = {}) {
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');

  try {
    const result = await client.query(
      `
        SELECT
          issuance_id,
          staff_id,
          code_hash,
          expires_at,
          attempts,
          used,
          invalidated_at
        FROM public.login_otps
        WHERE email = $1
        FOR UPDATE
      `,
      [EMAIL],
    );

    const record = result.rows[0];

    const timestamp = await client.query('SELECT clock_timestamp() AS now');

    const now = timestamp.rows[0].now;

    let outcome;

    if (!record || record.staff_id !== staffId) {
      outcome = 'invalid';
    } else if (record.invalidated_at !== null) {
      outcome = 'invalidated';
    } else if (record.used) {
      outcome = 'already_used';
    } else if (record.expires_at <= now) {
      outcome = 'expired';
    } else if (record.attempts >= MAX_ATTEMPTS) {
      outcome = 'attempts_exceeded';
    } else {
      const expected = Buffer.from(record.code_hash, 'hex');

      const candidate = Buffer.from(candidateHash, 'hex');

      const matches = candidate.length === expected.length && timingSafeEqual(candidate, expected);

      if (!matches) {
        await client.query(
          `
            UPDATE public.login_otps
            SET attempts = attempts + 1
            WHERE email = $1
              AND issuance_id = $2
          `,
          [EMAIL, record.issuance_id],
        );

        outcome = 'invalid';
      } else {
        await client.query(
          `
            UPDATE public.login_otps
            SET used = true
            WHERE email = $1
              AND issuance_id = $2
          `,
          [EMAIL, record.issuance_id],
        );

        outcome = 'consumed';
      }
    }

    await client.query(rollback ? 'ROLLBACK' : 'COMMIT');

    return outcome;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

// ============================================================
// 7. Conditional issuance invalidation
// ============================================================

async function invalidateIfCurrent(client, issuanceId) {
  const result = await client.query(
    `
      UPDATE public.login_otps
      SET invalidated_at = clock_timestamp()
      WHERE email = $1
        AND issuance_id = $2
        AND used = false
        AND invalidated_at IS NULL
    `,
    [EMAIL, issuanceId],
  );

  return result.rowCount === 1;
}

// ============================================================
// 8. Integration test suite
// ============================================================

async function main() {
  const a = await connect('a');
  const b = await connect('b');
  const c = await connect('c');

  // Test 1: Independent connections.

  const identities = await Promise.all(
    clients.map((client) => client.query('SELECT pg_backend_pid() AS pid')),
  );

  assert.equal(new Set(identities.map((result) => result.rows[0].pid)).size, 3);

  pass('Three independent OTP verification connections');

  // Test 2: Verify synthetic account.

  const fixture = await a.query(
    `
      SELECT id, email, role, is_active
      FROM public.staff
      WHERE id = $1
    `,
    [STAFF_ID],
  );

  assert.equal(fixture.rowCount, 1);
  assert.equal(fixture.rows[0].email, EMAIL);
  assert.equal(fixture.rows[0].role, 'faculty');
  assert.equal(fixture.rows[0].is_active, true);

  pass('Synthetic staff fixture verified');

  // Test 3: Initial OTP state.

  await issueOtp(a);

  let state = await readOtp(a);

  assert.equal(state.used, false);
  assert.equal(state.attempts, 0);
  assert.equal(state.invalidated_at, null);

  pass('OTP initialized with correct state');

  // Test 4: Three concurrent correct submissions.

  const validResults = await Promise.all(clients.map((client) => consumeOtp(client, VALID_HASH)));

  assert.equal(validResults.filter((result) => result === 'consumed').length, 1);

  assert.equal(validResults.filter((result) => result === 'already_used').length, 2);

  pass('Exactly one concurrent valid OTP submission succeeds');

  // Test 5: Verify committed consumption.

  state = await readOtp(b);

  assert.equal(state.used, true);

  pass('Consumed OTP state visible to other connections');

  // Test 6: Further replay rejected.

  assert.equal(await consumeOtp(c, VALID_HASH), 'already_used');

  pass('Previously consumed OTP cannot be reused');

  // Test 7: Concurrent incorrect attempts.

  await issueOtp(a);

  const invalidResults = (
    await Promise.all(
      clients.map(async (client) => {
        const results = [];

        for (let i = 0; i < 4; i += 1) {
          results.push(await consumeOtp(client, INVALID_HASH));
        }

        return results;
      }),
    )
  ).flat();

  assert.equal(invalidResults.filter((result) => result === 'invalid').length, 5);

  assert.equal(invalidResults.filter((result) => result === 'attempts_exceeded').length, 7);

  pass('Concurrent invalid submissions respect attempt limit');

  // Test 8: Verify no lost increments.

  state = await readOtp(a);

  assert.equal(state.attempts, 5);
  assert.equal(state.used, false);

  pass('Exactly five failed attempts persisted');

  // Test 9: Correct code after exhaustion.

  assert.equal(await consumeOtp(b, VALID_HASH), 'attempts_exceeded');

  pass('Correct OTP rejected after attempt exhaustion');

  // Test 10: Expired OTP.

  await issueOtp(a, { expired: true });

  assert.equal(await consumeOtp(b, VALID_HASH), 'expired');

  pass('Expired OTP rejected');

  // Test 11: Invalidated OTP.

  await issueOtp(a, { invalidated: true });

  assert.equal(await consumeOtp(b, VALID_HASH), 'invalidated');

  pass('Invalidated OTP rejected');

  // Test 12: Incorrect staff identity.

  await issueOtp(a);

  assert.equal(
    await consumeOtp(b, VALID_HASH, {
      staffId: '00000000-0000-4000-8000-000000009999',
    }),
    'invalid',
  );

  state = await readOtp(a);

  assert.equal(state.used, false);
  assert.equal(state.attempts, 0);

  pass('Incorrect staff identity cannot consume OTP');

  // Test 13: Rollback successful consumption.

  await issueOtp(a);

  assert.equal(
    await consumeOtp(a, VALID_HASH, {
      rollback: true,
    }),
    'consumed',
  );

  state = await readOtp(b);

  assert.equal(state.used, false);

  pass('Rolled-back consumption does not mark OTP used');

  // Test 14: OTP remains usable after rollback.

  assert.equal(await consumeOtp(c, VALID_HASH), 'consumed');

  pass('OTP remains usable after transaction rollback');

  // Test 15: Rollback failed attempt.

  await issueOtp(a);

  assert.equal(
    await consumeOtp(a, INVALID_HASH, {
      rollback: true,
    }),
    'invalid',
  );

  state = await readOtp(b);

  assert.equal(state.attempts, 0);

  pass('Rolled-back failed attempt does not increment counter');

  // Test 16: Replacement OTP rejects old hash.

  const oldIssuance = await issueOtp(a);

  const replacementHash = randomBytes(32).toString('hex');

  const newIssuance = await issueOtp(a, {
    hash: replacementHash,
  });

  assert.notEqual(oldIssuance, newIssuance);

  assert.equal(await consumeOtp(b, VALID_HASH), 'invalid');

  pass('Replacement OTP rejects previous code hash');

  // Test 17: Stale issuance invalidation.

  assert.equal(await invalidateIfCurrent(b, oldIssuance), false);

  state = await readOtp(c);

  assert.equal(state.issuance_id, newIssuance);
  assert.equal(state.invalidated_at, null);

  pass('Stale invalidation cannot invalidate replacement OTP');

  // Test 18: Replacement OTP remains valid.

  assert.equal(await consumeOtp(c, replacementHash), 'consumed');

  pass('Replacement OTP remains valid after stale invalidation');

  // Test 19: Consumed OTP cannot be invalidated.

  assert.equal(await invalidateIfCurrent(a, newIssuance), false);

  pass('Consumed OTP cannot be invalidated');

  // Test 20: Current unused issuance can be invalidated.

  const currentIssuance = await issueOtp(a);

  assert.equal(await invalidateIfCurrent(b, currentIssuance), true);

  assert.equal(await consumeOtp(c, VALID_HASH), 'invalidated');

  pass('Current unused issuance can be invalidated');

  console.log(`TOTAL OTP CONCURRENCY ASSERTIONS: ${passed}`);
}

// ============================================================
// 9. Execution and connection cleanup
// ============================================================

try {
  await main();
} catch (error) {
  console.error('OTP integration test failed:', error.name, error.code ?? '');

  if (error instanceof assert.AssertionError) {
    console.error(error.message);
  }

  process.exitCode = 1;
} finally {
  await Promise.allSettled(clients.map((client) => client.query('ROLLBACK')));

  if (clients.length > 0) {
    try {
      await clients[0].query(
        `
          DELETE FROM public.login_otps
          WHERE email = $1
            AND staff_id = $2
        `,
        [EMAIL, STAFF_ID],
      );

      console.log('Synthetic OTP cleanup: PASS');
    } catch {
      console.error('Synthetic OTP cleanup: FAILED');
      process.exitCode = 1;
    }
  }

  await Promise.allSettled(clients.map((client) => client.end()));
}

if (!process.exitCode) {
  console.log('OTP CONCURRENCY TESTS: PASS');
}
