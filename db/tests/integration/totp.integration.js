import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import pg from 'pg';

const { Client } = pg;

// ============================================================
// 1. Environment validation
// ============================================================

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString);
assert.equal(process.env.DB_INTEGRATION_TEST, 'schema-test');

const url = new URL(connectionString);

assert.equal(url.username, 'library_app');
assert.equal(url.hostname, 'postgres');
assert.equal(url.pathname, '/xie_library');

// ============================================================
// 2. Test configuration
// ============================================================

const STAFF_ID = '00000000-0000-4000-8000-000000001002';

const XIE_ID = 'TEST-INTEGRATION-TOTP-001';

const EMAIL = 'integration.totp@xavier.ac.in';

const BASE_STEP = Math.floor(Date.now() / 30000);

const MAX_ATTEMPTS = 5;

const clients = [];

let passed = 0;

function pass(message) {
  passed += 1;
  console.log(`PASS: ${message}`);
}

function generateHash() {
  return randomBytes(32).toString('hex');
}

// ============================================================
// 3. Independent restricted connections
// ============================================================

async function connect(name) {
  const client = new Client({
    connectionString,
    application_name: `xie-integration-totp-${name}`,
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
// 4. Transaction helper
// ============================================================

async function transaction(client, operation, rollback = false) {
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');

  try {
    const result = await operation();

    await client.query(rollback ? 'ROLLBACK' : 'COMMIT');

    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

// ============================================================
// 5. Staff and person locking
// ============================================================

async function lockStaff(client, staffId) {
  const result = await client.query(
    `
      SELECT
        s.id,
        s.xie_id,
        s.email,
        s.role,
        s.is_active,
        s.totp_secret_encrypted IS NOT NULL AS enrolled,
        s.totp_last_used_step
      FROM public.staff AS s
      WHERE s.id = $1
      FOR UPDATE OF s
    `,
    [staffId],
  );

  const staff = result.rows[0];

  if (!staff) {
    return null;
  }

  const person = await client.query(
    `
      SELECT is_active
      FROM public.people
      WHERE xie_id = $1
      FOR SHARE
    `,
    [staff.xie_id],
  );

  return {
    ...staff,
    personIsActive: person.rows[0]?.is_active === true,
  };
}

// ============================================================
// 6. Challenge issuance and replacement
// ============================================================

async function issueChallenge(client, { expired = false, attempts = 0 } = {}) {
  const challengeHash = generateHash();

  await transaction(client, async () => {
    const staff = await lockStaff(client, STAFF_ID);

    assert.ok(staff);

    // Invalidate any existing pending challenge.

    await client.query(
      `
        UPDATE public.totp_challenges
        SET consumed_at = clock_timestamp()
        WHERE staff_id = $1
          AND consumed_at IS NULL
      `,
      [STAFF_ID],
    );

    await client.query(
      `
        INSERT INTO public.totp_challenges (
          id_hash,
          staff_id,
          created_at,
          expires_at,
          attempts
        )
        SELECT
          $1,
          $2,
          created_at,
          created_at + INTERVAL '5 minutes',
          $4
        FROM (
          SELECT CASE
            WHEN $3::boolean
              THEN clock_timestamp() - INTERVAL '10 minutes'
            ELSE clock_timestamp()
          END AS created_at
        ) AS fixture
      `,
      [challengeHash, STAFF_ID, expired, attempts],
    );
  });

  return challengeHash;
}

// ============================================================
// 7. Read committed database state
// ============================================================

async function readState(client, challengeHash) {
  const result = await client.query(
    `
      SELECT
        s.totp_last_used_step,
        c.attempts,
        c.consumed_at,
        (
          SELECT COUNT(*)::integer
          FROM public.sessions
          WHERE staff_id = s.id
        ) AS session_count
      FROM public.staff AS s
      JOIN public.totp_challenges AS c
        ON c.staff_id = s.id
      WHERE s.id = $1
        AND c.id_hash = $2
    `,
    [STAFF_ID, challengeHash],
  );

  assert.equal(result.rowCount, 1);

  return result.rows[0];
}

// ============================================================
// 8. Reference transactional TOTP verification
// ============================================================

async function verifyChallenge(
  client,
  challengeHash,
  matchedStep,
  { staffId = STAFF_ID, rollback = false, sessionHash = generateHash() } = {},
) {
  return transaction(
    client,
    async () => {
      // Always acquire the staff lock first.

      const staff = await lockStaff(client, staffId);

      if (!staff) {
        return 'invalid_staff';
      }

      if (!staff.is_active || !staff.personIsActive) {
        return 'inactive';
      }

      if (!['admin', 'librarian'].includes(staff.role)) {
        return 'invalid_role';
      }

      if (!staff.enrolled) {
        return 'not_enrolled';
      }

      // Acquire the challenge lock second,
      // after locking the associated person.

      const result = await client.query(
        `
          SELECT
            id_hash,
            staff_id,
            expires_at,
            attempts,
            consumed_at
          FROM public.totp_challenges
          WHERE id_hash = $1
            AND staff_id = $2
          FOR UPDATE
        `,
        [challengeHash, staffId],
      );

      const challenge = result.rows[0];

      if (!challenge) {
        return 'invalid_challenge';
      }

      const timestamp = await client.query('SELECT clock_timestamp() AS now');

      const now = timestamp.rows[0].now;

      if (challenge.consumed_at !== null) {
        return 'already_consumed';
      }

      if (challenge.expires_at <= now) {
        return 'expired';
      }

      if (challenge.attempts >= MAX_ATTEMPTS) {
        return 'attempts_exceeded';
      }

      // A null step represents an unsuccessful
      // cryptographic TOTP verification.

      if (matchedStep === null) {
        await client.query(
          `
            UPDATE public.totp_challenges
            SET
              attempts = attempts + 1,
              consumed_at = CASE
                WHEN attempts + 1 >= $2
                  THEN GREATEST(created_at, clock_timestamp())
                ELSE consumed_at
              END
            WHERE id_hash = $1
          `,
          [challengeHash, MAX_ATTEMPTS],
        );

        return 'invalid_code';
      }

      assert.ok(Number.isSafeInteger(matchedStep));
      assert.ok(matchedStep >= 0);

      // PostgreSQL bigint values are returned as strings.

      if (
        staff.totp_last_used_step !== null &&
        BigInt(matchedStep) <= BigInt(staff.totp_last_used_step)
      ) {
        return 'replayed_step';
      }

      // Operation 1: Advance the replay-prevention state.

      const updated = await client.query(
        `
          UPDATE public.staff
          SET totp_last_used_step = $2
          WHERE id = $1
            AND (
              totp_last_used_step IS NULL
              OR totp_last_used_step < $2
            )
        `,
        [staffId, matchedStep],
      );

      assert.equal(updated.rowCount, 1);

      // Operation 2: Consume the challenge.

      const consumed = await client.query(
        `
          UPDATE public.totp_challenges
          SET consumed_at = $2
          WHERE id_hash = $1
            AND consumed_at IS NULL
            AND expires_at > $2
            AND attempts < $3
        `,
        [challengeHash, now, MAX_ATTEMPTS],
      );

      assert.equal(consumed.rowCount, 1);

      // Operation 3: Create the authenticated session.

      await client.query(
        `
          INSERT INTO public.sessions (
            id_hash,
            staff_id,
            created_at,
            last_seen,
            expires_at,
            ip,
            user_agent
          )
          VALUES (
            $1,
            $2,
            $3,
            $3,
            $3::timestamptz + INTERVAL '12 hours',
            NULL,
            'Synthetic TOTP integration test'
          )
        `,
        [sessionHash, staffId, now],
      );

      return 'authenticated';
    },
    rollback,
  );
}

// ============================================================
// 9. Integration tests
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

  pass('Three independent restricted connections');

  // Test 2: Fixture verification.

  const fixture = await a.query(
    `
      SELECT
        email,
        role,
        is_active,
        totp_last_used_step,
        totp_secret_encrypted IS NOT NULL AS enrolled
      FROM public.staff
      WHERE id = $1
    `,
    [STAFF_ID],
  );

  assert.equal(fixture.rowCount, 1);
  assert.equal(fixture.rows[0].email, EMAIL);
  assert.equal(fixture.rows[0].role, 'librarian');
  assert.equal(fixture.rows[0].is_active, true);
  assert.equal(fixture.rows[0].enrolled, true);
  assert.equal(fixture.rows[0].totp_last_used_step, null);

  pass('Synthetic enrolled staff fixture verified');

  // Test 3: Initial challenge state.

  let challenge = await issueChallenge(a);

  let state = await readState(a, challenge);

  assert.equal(state.attempts, 0);
  assert.equal(state.consumed_at, null);
  assert.equal(state.session_count, 0);

  pass('Challenge initialized correctly');

  // Test 4: Concurrent valid verification.

  const concurrent = await Promise.all(
    clients.map((client) => verifyChallenge(client, challenge, BASE_STEP)),
  );

  assert.equal(concurrent.filter((result) => result === 'authenticated').length, 1);

  assert.equal(concurrent.filter((result) => result === 'already_consumed').length, 2);

  pass('Exactly one concurrent challenge verification succeeds');

  // Test 5: Exactly one session.

  state = await readState(b, challenge);

  assert.equal(state.session_count, 1);
  assert.equal(state.totp_last_used_step, String(BASE_STEP));
  assert.ok(state.consumed_at);

  pass('Exactly one session and accepted step committed');

  // Test 6: Consumed challenge replay.

  assert.equal(await verifyChallenge(c, challenge, BASE_STEP), 'already_consumed');

  pass('Consumed challenge cannot be reused');

  // Test 7: Replay through a new challenge.

  challenge = await issueChallenge(a);

  assert.equal(await verifyChallenge(b, challenge, BASE_STEP), 'replayed_step');

  pass('Same TOTP step rejected through replacement challenge');

  // Test 8: Older step.

  assert.equal(await verifyChallenge(c, challenge, BASE_STEP - 1), 'replayed_step');

  pass('Older TOTP step rejected');

  // Test 9: Newer step.

  assert.equal(await verifyChallenge(b, challenge, BASE_STEP + 1), 'authenticated');

  state = await readState(a, challenge);

  assert.equal(state.totp_last_used_step, String(BASE_STEP + 1));
  assert.equal(state.session_count, 2);

  pass('Newer TOTP step accepted');

  // Test 10: Concurrent failed attempts.

  challenge = await issueChallenge(a);

  const failures = (
    await Promise.all(
      clients.map(async (client) => {
        const results = [];

        for (let i = 0; i < 4; i += 1) {
          results.push(await verifyChallenge(client, challenge, null));
        }

        return results;
      }),
    )
  ).flat();

  assert.equal(failures.filter((result) => result === 'invalid_code').length, 5);

  assert.equal(failures.filter((result) => result === 'already_consumed').length, 7);

  pass('Concurrent failures respect five-attempt limit');

  // Test 11: Persisted attempts.

  state = await readState(b, challenge);

  assert.equal(state.attempts, 5);
  assert.ok(state.consumed_at);
  assert.equal(state.session_count, 2);

  pass('Exactly five failed attempts persisted');

  // Test 12: Correct step after exhaustion.

  assert.equal(await verifyChallenge(c, challenge, BASE_STEP + 2), 'already_consumed');

  pass('Exhausted challenge rejects correct verification');

  // Test 13: Expired challenge.

  challenge = await issueChallenge(a, { expired: true });

  assert.equal(await verifyChallenge(b, challenge, BASE_STEP + 2), 'expired');

  pass('Expired challenge rejected');

  // Test 14: Incorrect staff identity.

  challenge = await issueChallenge(a);

  assert.equal(
    await verifyChallenge(b, challenge, BASE_STEP + 2, {
      staffId: '00000000-0000-4000-8000-000000009999',
    }),
    'invalid_staff',
  );

  pass('Unknown staff identity rejected');

  // Test 15: Inactive staff.

  await a.query('UPDATE public.staff SET is_active = false WHERE id = $1', [STAFF_ID]);

  assert.equal(await verifyChallenge(b, challenge, BASE_STEP + 2), 'inactive');

  await a.query('UPDATE public.staff SET is_active = true WHERE id = $1', [STAFF_ID]);

  pass('Inactive staff account rejected');

  // Test 16: Inactive person.

  await a.query('UPDATE public.people SET is_active = false WHERE xie_id = $1', [XIE_ID]);

  assert.equal(await verifyChallenge(b, challenge, BASE_STEP + 2), 'inactive');

  await a.query('UPDATE public.people SET is_active = true WHERE xie_id = $1', [XIE_ID]);

  pass('Inactive associated person rejected');

  // Test 17: Unauthorized role.

  await a.query("UPDATE public.staff SET role = 'faculty' WHERE id = $1", [STAFF_ID]);

  assert.equal(await verifyChallenge(b, challenge, BASE_STEP + 2), 'invalid_role');

  await a.query("UPDATE public.staff SET role = 'librarian' WHERE id = $1", [STAFF_ID]);

  pass('Unauthorized TOTP role rejected');

  // Test 18: Missing enrollment.

  await a.query('UPDATE public.staff SET totp_secret_encrypted = NULL WHERE id = $1', [STAFF_ID]);

  assert.equal(await verifyChallenge(b, challenge, BASE_STEP + 2), 'not_enrolled');

  await a.query(
    `
      UPDATE public.staff
      SET totp_secret_encrypted = convert_to('synthetic-test-only', 'UTF8')
      WHERE id = $1
    `,
    [STAFF_ID],
  );

  pass('Missing TOTP enrollment rejected');

  state = await readState(b, challenge);

  assert.equal(state.session_count, 0);
  assert.equal(state.totp_last_used_step, null);
  assert.ok(state.consumed_at);

  pass('Security lifecycle changes revoke credentials and reset replay state');

  challenge = await issueChallenge(a);

  assert.equal(await verifyChallenge(a, challenge, BASE_STEP), 'authenticated');

  challenge = await issueChallenge(a);

  assert.equal(await verifyChallenge(b, challenge, BASE_STEP + 1), 'authenticated');

  challenge = await issueChallenge(a);

  state = await readState(c, challenge);

  assert.equal(state.session_count, 2);
  assert.equal(state.totp_last_used_step, String(BASE_STEP + 1));
  assert.equal(state.consumed_at, null);

  pass('Fresh authentication baseline established after lifecycle changes');

  // Test 19: Explicit transaction rollback.

  assert.equal(
    await verifyChallenge(a, challenge, BASE_STEP + 2, {
      rollback: true,
    }),
    'authenticated',
  );

  state = await readState(b, challenge);

  assert.equal(state.totp_last_used_step, String(BASE_STEP + 1));
  assert.equal(state.consumed_at, null);
  assert.equal(state.session_count, 2);

  pass('Rollback restores challenge, accepted step and session state');

  // Test 20: Force session insertion failure.

  const existingSession = await a.query(
    `
      SELECT id_hash
      FROM public.sessions
      WHERE staff_id = $1
      LIMIT 1
    `,
    [STAFF_ID],
  );

  assert.equal(existingSession.rowCount, 1);

  await assert.rejects(
    verifyChallenge(b, challenge, BASE_STEP + 2, {
      sessionHash: existingSession.rows[0].id_hash,
    }),
    { code: '23505' },
  );

  state = await readState(c, challenge);

  assert.equal(state.totp_last_used_step, String(BASE_STEP + 1));
  assert.equal(state.consumed_at, null);
  assert.equal(state.session_count, 2);

  pass('Failed session insertion rolls back all authentication changes');

  // Test 21: Recovery after failed transaction.

  assert.equal(await verifyChallenge(c, challenge, BASE_STEP + 2), 'authenticated');

  state = await readState(a, challenge);

  assert.equal(state.totp_last_used_step, String(BASE_STEP + 2));
  assert.equal(state.session_count, 3);

  pass('Challenge remains usable after failed session insertion');

  // Test 22: Concurrent challenge replacement.

  const replacements = await Promise.all(clients.map((client) => issueChallenge(client)));

  assert.equal(new Set(replacements).size, 3);

  const pending = await a.query(
    `
      SELECT id_hash
      FROM public.totp_challenges
      WHERE staff_id = $1
        AND consumed_at IS NULL
    `,
    [STAFF_ID],
  );

  assert.equal(pending.rowCount, 1);

  const pendingHash = pending.rows[0].id_hash;

  assert.ok(replacements.includes(pendingHash));

  pass('Concurrent replacement leaves exactly one pending challenge');

  // Test 23: Superseded challenges rejected.

  for (const hash of replacements) {
    if (hash !== pendingHash) {
      assert.equal(await verifyChallenge(b, hash, BASE_STEP + 3), 'already_consumed');
    }
  }

  pass('Superseded challenges cannot authenticate');

  // Test 24: Concurrent competing time steps.

  const competing = await Promise.all([
    verifyChallenge(a, pendingHash, BASE_STEP + 3),
    verifyChallenge(b, pendingHash, BASE_STEP + 4),
    verifyChallenge(c, pendingHash, BASE_STEP + 5),
  ]);

  assert.equal(competing.filter((result) => result === 'authenticated').length, 1);

  const acceptedIndex = competing.indexOf('authenticated');

  const acceptedStep = BASE_STEP + 3 + acceptedIndex;

  state = await readState(a, pendingHash);

  assert.equal(state.totp_last_used_step, String(acceptedStep));
  assert.equal(state.session_count, 4);

  pass('Competing time steps produce exactly one authenticated session');

  // Test 25: No backward movement.

  challenge = await issueChallenge(a);

  assert.equal(await verifyChallenge(b, challenge, acceptedStep - 1), 'replayed_step');

  state = await readState(c, challenge);

  assert.equal(state.totp_last_used_step, String(acceptedStep));
  assert.equal(state.session_count, 4);

  pass('Accepted TOTP step cannot move backward through verification');

  console.log(`TOTAL TOTP CONCURRENCY ASSERTIONS: ${passed}`);
}

// ============================================================
// 10. Execution and cleanup
// ============================================================

try {
  await main();
} catch (error) {
  console.error('TOTP integration test failed:', error.name, error.code ?? '');

  if (error instanceof assert.AssertionError) {
    console.error(error.message);
  }

  process.exitCode = 1;
} finally {
  await Promise.allSettled(clients.map((client) => client.query('ROLLBACK')));

  if (clients.length > 0) {
    try {
      await transaction(clients[0], async () => {
        await clients[0].query('DELETE FROM public.sessions WHERE staff_id = $1', [STAFF_ID]);

        await clients[0].query('DELETE FROM public.totp_challenges WHERE staff_id = $1', [
          STAFF_ID,
        ]);
      });

      console.log('Synthetic TOTP cleanup: PASS');
    } catch {
      console.error('Synthetic TOTP cleanup: FAILED');
      process.exitCode = 1;
    }
  }

  await Promise.allSettled(clients.map((client) => client.end()));
}

if (!process.exitCode) {
  console.log('TOTP CONCURRENCY TESTS: PASS');
}
