import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import pg from 'pg';

const { Client } = pg;

const connectionString = process.env.DATABASE_URL;

assert.ok(connectionString, 'DATABASE_URL is required');

assert.equal(
  process.env.DB_INTEGRATION_TEST,
  'schema-test',
  'Explicit integration-test authorization required',
);

const url = new URL(connectionString);

assert.equal(url.username, 'library_app');
assert.equal(url.pathname, '/xie_library');
assert.equal(url.hostname, 'postgres');

const clients = [];
const keyHash = randomBytes(32).toString('hex');

let passed = 0;

function pass(message) {
  passed += 1;
  console.log(`PASS: ${message}`);
}

async function connect(name) {
  const client = new Client({
    connectionString,
    application_name: `xie-integration-${name}`,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
    lock_timeout: 10000,
    idle_in_transaction_session_timeout: 30000,
  });

  clients.push(client);

  await client.connect();

  return client;
}

async function countEvents(client) {
  const result = await client.query(
    `
      SELECT COUNT(*)::integer AS count
      FROM public.auth_rate_limit_events
      WHERE scope = $1
        AND key_hash = $2
    `,
    ['otp_request_email', keyHash],
  );

  return result.rows[0].count;
}

async function insertEvent(client) {
  await client.query(
    `
      INSERT INTO public.auth_rate_limit_events (
        scope,
        key_hash
      )
      VALUES ($1, $2)
    `,
    ['otp_request_email', keyHash],
  );
}

async function acquireLock(client) {
  await client.query(
    `
      SELECT pg_advisory_xact_lock(
        hashtextextended($1, 0)
      )
    `,
    [`integration:otp_request_email:${keyHash}`],
  );
}

async function consumeRateLimit(client, limit) {
  await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');

  try {
    await acquireLock(client);

    const timestamp = await client.query('SELECT clock_timestamp() AS now');

    const now = timestamp.rows[0].now;

    const result = await client.query(
      `
        SELECT COUNT(*)::integer AS count
        FROM public.auth_rate_limit_events
        WHERE scope = $1
          AND key_hash = $2
          AND occurred_at > $3::timestamptz - INTERVAL '1 hour'
          AND occurred_at <= $3::timestamptz
      `,
      ['otp_request_email', keyHash, now],
    );

    const allowed = result.rows[0].count < limit;

    if (allowed) {
      await client.query(
        `
          INSERT INTO public.auth_rate_limit_events (
            scope,
            key_hash,
            occurred_at
          )
          VALUES ($1, $2, $3)
        `,
        ['otp_request_email', keyHash, now],
      );
    }

    await client.query('COMMIT');

    return allowed;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main() {
  const a = await connect('a');
  const b = await connect('b');
  const c = await connect('c');

  // 1. Verify independent database connections.

  const identities = await Promise.all(
    clients.map((client) =>
      client.query(`
        SELECT
          current_user AS role,
          current_database() AS database,
          pg_backend_pid() AS pid
      `),
    ),
  );

  for (const result of identities) {
    assert.equal(result.rows[0].role, 'library_app');
    assert.equal(result.rows[0].database, 'xie_library');
  }

  const pids = identities.map((result) => result.rows[0].pid);

  assert.equal(new Set(pids).size, 3);

  pass('Three independent restricted connections');

  // 2. Verify uncommitted data isolation.

  await a.query('BEGIN');

  await insertEvent(a);

  assert.equal(await countEvents(a), 1);
  assert.equal(await countEvents(b), 0);

  pass('Uncommitted event invisible to other connections');

  // 3. Verify transaction rollback.

  await a.query('ROLLBACK');

  assert.equal(await countEvents(a), 0);
  assert.equal(await countEvents(b), 0);

  pass('Rollback removes uncommitted event');

  // 4. Verify committed data visibility.

  await a.query('BEGIN');

  await insertEvent(a);

  await a.query('COMMIT');

  assert.equal(await countEvents(b), 1);
  assert.equal(await countEvents(c), 1);

  pass('Committed event visible to independent connections');

  // 5. Verify transaction advisory-lock exclusion.

  await a.query('BEGIN');

  await acquireLock(a);

  await b.query('BEGIN');

  const blocked = await b.query(
    `
      SELECT pg_try_advisory_xact_lock(
        hashtextextended($1, 0)
      ) AS acquired
    `,
    [`integration:otp_request_email:${keyHash}`],
  );

  assert.equal(blocked.rows[0].acquired, false);

  pass('Competing transaction cannot acquire held lock');

  // 6. Verify lock release after rollback.

  await a.query('ROLLBACK');

  const released = await b.query(
    `
      SELECT pg_try_advisory_xact_lock(
        hashtextextended($1, 0)
      ) AS acquired
    `,
    [`integration:otp_request_email:${keyHash}`],
  );

  assert.equal(released.rows[0].acquired, true);

  await b.query('ROLLBACK');

  pass('Transaction rollback releases advisory lock');

  // 7. Verify concurrent threshold enforcement.
  // One event already exists. Four more may be accepted.

  const results = await Promise.all(
    clients.map(async (client) => {
      const outcomes = [];

      for (let i = 0; i < 5; i += 1) {
        outcomes.push(await consumeRateLimit(client, 5));
      }

      return outcomes;
    }),
  );

  const outcomes = results.flat();

  const accepted = outcomes.filter(Boolean).length;

  const rejected = outcomes.length - accepted;

  assert.equal(accepted, 4);
  assert.equal(rejected, 11);

  pass('Concurrent requests respect five-event threshold');

  assert.equal(await countEvents(c), 5);

  pass('Exactly five committed events persisted');

  // 8. Verify exhausted threshold.

  assert.equal(await consumeRateLimit(a, 5), false);

  assert.equal(await countEvents(b), 5);

  pass('Rejected request does not create an event');

  console.log(`TOTAL CONCURRENCY ASSERTIONS: ${passed}`);
}

try {
  await main();
} catch (error) {
  console.error('Integration test failed:', error.name, error.code ?? '');

  if (error instanceof assert.AssertionError) {
    console.error(error.message);
  }

  process.exitCode = 1;
} finally {
  // Roll back any unfinished transactions first.

  await Promise.allSettled(clients.map((client) => client.query('ROLLBACK')));

  // Remove only this run's randomly identified fixtures.

  if (clients.length > 0) {
    try {
      await clients[0].query(
        `
          DELETE FROM public.auth_rate_limit_events
          WHERE scope = $1
            AND key_hash = $2
        `,
        ['otp_request_email', keyHash],
      );

      assert.equal(await countEvents(clients[0]), 0);

      console.log('Synthetic fixture cleanup: PASS');
    } catch {
      console.error('Synthetic fixture cleanup: FAILED');
      process.exitCode = 1;
    }
  }

  await Promise.allSettled(clients.map((client) => client.end()));
}

if (!process.exitCode) {
  console.log('DATABASE CONCURRENCY TESTS: PASS');
}
