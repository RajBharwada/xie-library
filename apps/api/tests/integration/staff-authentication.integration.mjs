import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import pg from 'pg';

import { buildRuntimeApp } from '../../dist/runtime-app.js';
import { loadEnv } from '../../dist/config/env.js';
import { loadDatabaseEnv } from '../../dist/config/database-env.js';
import { loadSecurityEnv } from '../../dist/config/security-env.js';
import { loadAuthPolicy } from '../../dist/config/auth-policy.js';

import { createRuntimeAuthenticationFactory } from '../../dist/auth/runtime-authentication.js';

import { AuthenticationCompletionService } from '../../dist/auth/services/authentication-completion.service.js';

import { encryptSecret } from '../../dist/auth/crypto/encryption.js';

import { decodeTotpSecret, generateTotpCode, totpStep } from '../../dist/auth/crypto/totp.js';

assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.DB_INTEGRATION_TEST, 'schema-test');

const databaseUrl = process.env.DATABASE_URL;

assert(databaseUrl);

const url = new URL(databaseUrl);

assert.equal(url.username, 'library_app');
assert.equal(url.hostname, 'postgres');
assert.equal(url.pathname, '/xie_library');

const security = loadSecurityEnv({
  SESSION_SECRET: '11'.repeat(32),
  OTP_HMAC_SECRET: '22'.repeat(32),
  TOTP_ENC_KEY: '33'.repeat(32),
});

const origin = 'http://localhost:8080';

const env = loadEnv({
  NODE_ENV: 'test',
  APP_ORIGIN: origin,
  LOG_LEVEL: 'silent',
});

const databaseEnv = loadDatabaseEnv({
  DATABASE_URL: databaseUrl,
});

const messages = [];

const mailer = {
  async send(message) {
    messages.push(message);
  },
};

const logger = {
  error() {},
  warn() {},
  info() {},
  debug() {},
};

const client = new pg.Client({
  connectionString: databaseUrl,
  connectionTimeoutMillis: 5000,
  statement_timeout: 5000,
});

const fixtureId = process.env.XIE_FIXTURE_A_ID;

assert(typeof fixtureId === 'string' && /^[a-f0-9-]{36}$/.test(fixtureId));

const faculty = {
  id: fixtureId,
  xieId: `TEST-AUTH-${fixtureId}`,
  email: `auth.${fixtureId}@xavier.ac.in`,
  fullName: 'Synthetic Authentication Faculty',
  role: 'faculty',
};

const adminId = process.env.XIE_FIXTURE_B_ID;

assert(typeof adminId === 'string' && /^[a-f0-9-]{36}$/.test(adminId));

assert.notEqual(adminId, fixtureId);

const admin = {
  id: adminId,
  xieId: `TEST-AUTH-${adminId}`,
  email: `auth.${adminId}@xavier.ac.in`,
  fullName: 'Synthetic Authentication Administrator',
  role: 'admin',
};

const encodedSecret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

let app;
let runtimeDatabase;
let checks = 0;

function pass(message) {
  checks++;
  console.log(`PASS ${checks}: ${message}`);
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

async function insertStaff(staff, secret = null) {
  await client.query(
    `INSERT INTO public.people
       (xie_id, person_type, full_name, department, designation, email)
     VALUES ($1, 'faculty', $2, 'Library', 'Test Faculty', $3)`,
    [staff.xieId, staff.fullName, staff.email],
  );

  await client.query(
    `INSERT INTO public.staff
       (id, xie_id, email, role, totp_secret_encrypted)
     VALUES ($1, $2, $3, $4, convert_to($5, 'UTF8'))`,
    [staff.id, staff.xieId, staff.email, staff.role, secret],
  );
}

async function request(path, { method = 'GET', payload, cookie, trusted = true } = {}) {
  const headers = {};

  if (method === 'POST') {
    headers.origin = trusted ? origin : 'https://untrusted.example';
  }

  if (cookie !== undefined) {
    headers.cookie = cookie;
  }

  const response = await app.inject({
    method,
    url: `/api/auth${path}`,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });

  assert.equal(response.headers['cache-control'], 'no-store');

  return response;
}

function cookieFrom(response, name) {
  const values = response.headers['set-cookie'];

  const cookies = Array.isArray(values) ? values : values === undefined ? [] : [values];

  const value = cookies.find(
    (item) =>
      item.startsWith(`${name}=`) &&
      /^[A-Za-z0-9_-]{43}$/.test(item.split(';')[0].slice(name.length + 1)),
  );

  assert(value);
  assert(/;\s*HttpOnly/i.test(value));

  return value.split(';')[0];
}

async function requestCode(staff) {
  const before = messages.length;

  const response = await request('/request-code', {
    method: 'POST',
    payload: { email: staff.email },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(messages.length, before + 1);

  const message = messages.at(-1);

  assert.equal(message.to, staff.email);

  const match = message.text.match(/Your verification code is: ([0-9]{6})/);

  assert(match);

  return match[1];
}

async function verifyCode(staff, code, cookie) {
  return request('/verify-code', {
    method: 'POST',
    cookie,
    payload: {
      email: staff.email,
      code,
    },
  });
}

async function expectMe(cookie, staff) {
  const response = await request('/me', { cookie });

  assert.equal(response.statusCode, 200);

  assert.deepEqual(response.json(), {
    staff: {
      id: staff.id,
      xieId: staff.xieId,
      fullName: staff.fullName,
      email: staff.email,
      role: staff.role,
    },
  });
}

try {
  await client.connect();

  const identity = await client.query('SELECT current_user, current_database()');

  assert.equal(identity.rows[0].current_user, 'library_app');
  assert.equal(identity.rows[0].current_database, 'xie_library');

  pass('Restricted application database identity');

  await insertStaff(faculty);

  await insertStaff(
    admin,
    encryptSecret(encodedSecret, security.TOTP_ENC_KEY, `staff-totp:${admin.id}`),
  );

  app = await buildRuntimeApp(env, databaseEnv, logger, {
    authenticationFactory: (database, runtimeEnv) => {
      runtimeDatabase = database;

      return createRuntimeAuthenticationFactory({
        policy: loadAuthPolicy({}),
        security,
        mailer,
        cooldownMs: 60_000,
      })(database, runtimeEnv);
    },
  });

  pass('Real runtime application initialized');

  assert.equal((await request('/me')).statusCode, 401);

  pass('Anonymous staff request rejected');

  assert.equal(
    (
      await request('/request-code', {
        method: 'POST',
        trusted: false,
        payload: { email: faculty.email },
      })
    ).statusCode,
    403,
  );

  assert.equal(messages.length, 0);

  pass('Untrusted origin rejected without email delivery');

  const facultyCode = await requestCode(faculty);

  pass('Faculty OTP issued through PostgreSQL');

  const wrongCode = facultyCode === '000000' ? '111111' : '000000';

  assert.equal((await verifyCode(faculty, wrongCode)).statusCode, 401);

  const attempts = await client.query('SELECT attempts FROM public.login_otps WHERE email = $1', [
    faculty.email,
  ]);

  assert.equal(attempts.rows[0].attempts, 1);

  pass('Invalid OTP attempt persisted');

  const facultyLogin = await verifyCode(faculty, facultyCode);

  assert.equal(facultyLogin.statusCode, 200);
  assert.equal(facultyLogin.json().status, 'authenticated');

  const facultyCookie = cookieFrom(facultyLogin, 'xie_session');

  const rawSession = facultyCookie.slice('xie_session='.length);

  assert(!facultyLogin.body.includes(rawSession));

  const stored = await client.query('SELECT id_hash FROM public.sessions WHERE staff_id = $1', [
    faculty.id,
  ]);

  assert.equal(stored.rowCount, 1);
  assert.equal(stored.rows[0].id_hash, digest(rawSession));

  pass('Faculty authenticated with hashed session storage');

  await expectMe(facultyCookie, faculty);

  pass('Authenticated faculty profile returned');

  await client.query('BEGIN');

  try {
    const deleted = await client.query(
      'DELETE FROM public.sessions WHERE id_hash = $1 RETURNING id_hash',
      [digest(rawSession)],
    );

    assert.equal(deleted.rowCount, 1);

    const missing = await client.query('SELECT id_hash FROM public.sessions WHERE id_hash = $1', [
      digest(rawSession),
    ]);

    assert.equal(missing.rowCount, 0);

    throw new Error('Synthetic credential transaction failure');
  } catch (error) {
    await client.query('ROLLBACK');

    assert.equal(error.message, 'Synthetic credential transaction failure');
  }

  await expectMe(facultyCookie, faculty);

  pass('PostgreSQL rollback restores revoked session');

  assert.equal((await verifyCode(faculty, facultyCode)).statusCode, 401);

  pass('Consumed OTP cannot be reused');

  await client.query(
    `UPDATE public.staff
     SET role = 'admin',
         totp_secret_encrypted = convert_to($2, 'UTF8')
     WHERE id = $1`,
    [faculty.id, encryptSecret(encodedSecret, security.TOTP_ENC_KEY, `staff-totp:${faculty.id}`)],
  );

  assert.equal((await request('/me', { cookie: facultyCookie })).statusCode, 401);

  pass('Role elevation revokes existing OTP-only session');

  const adminCode = await requestCode(admin);

  const adminLogin = await verifyCode(admin, adminCode, facultyCookie);

  assert.equal(adminLogin.statusCode, 200);
  assert.deepEqual(adminLogin.json(), {
    status: 'totp_required',
  });

  const challengeCookie = cookieFrom(adminLogin, 'xie_totp_challenge');

  const rawChallenge = challengeCookie.slice('xie_totp_challenge='.length);

  assert(!adminLogin.body.includes(rawChallenge));

  pass('Administrator OTP requires TOTP');

  assert.equal(
    (
      await request('/me', {
        cookie: challengeCookie,
      })
    ).statusCode,
    401,
  );

  pass('TOTP challenge cannot authenticate staff requests');

  const previousSession = await client.query(
    'SELECT id_hash FROM public.sessions WHERE id_hash = $1',
    [digest(rawSession)],
  );

  assert.equal(previousSession.rowCount, 0);

  const replacementPendingChallenge = await client.query(
    `SELECT id_hash
       FROM public.totp_challenges
      WHERE id_hash = $1
        AND consumed_at IS NULL`,
    [digest(rawChallenge)],
  );

  assert.equal(replacementPendingChallenge.rowCount, 1);

  pass('New challenge persisted without restoring obsolete session');

  const secret = decodeTotpSecret(encodedSecret);

  let totp;

  try {
    totp = generateTotpCode(secret, totpStep(new Date()));
  } finally {
    secret.fill(0);
  }

  const totpResponse = await request('/totp', {
    method: 'POST',
    cookie: challengeCookie,
    payload: { code: totp },
  });

  assert.equal(totpResponse.statusCode, 200);
  assert.equal(totpResponse.json().status, 'authenticated');

  const adminCookie = cookieFrom(totpResponse, 'xie_session');

  await expectMe(adminCookie, admin);

  pass('Administrator TOTP creates authenticated session');

  const consumed = await client.query(
    `SELECT consumed_at IS NOT NULL AS consumed
       FROM public.totp_challenges
      WHERE id_hash = $1`,
    [digest(rawChallenge)],
  );

  assert.equal(consumed.rowCount, 1);
  assert.equal(consumed.rows[0].consumed, true);

  pass('Successful TOTP persists challenge consumption');

  assert.equal(
    (
      await request('/totp', {
        method: 'POST',
        cookie: challengeCookie,
        payload: { code: totp },
      })
    ).statusCode,
    401,
  );

  pass('Consumed TOTP challenge rejected');

  const logout = await request('/logout', {
    method: 'POST',
    cookie: adminCookie,
  });

  assert.equal(logout.statusCode, 200);

  assert.deepEqual(logout.json(), {
    status: 'logged_out',
  });

  assert.equal(
    (
      await request('/me', {
        cookie: adminCookie,
      })
    ).statusCode,
    401,
  );

  pass('Logout revokes administrator session');

  const loggedOutSession = await client.query(
    'SELECT id_hash FROM public.sessions WHERE id_hash = $1',
    [digest(adminCookie.slice('xie_session='.length))],
  );

  assert.equal(loggedOutSession.rowCount, 0);

  pass('Logout physically removes persisted session');

  // Reuse only the synthetic faculty fixture, which was elevated
  // to administrator earlier in this integration test.
  await client.query(
    `UPDATE public.login_otps
     SET issued_at = issued_at - interval '2 minutes',
         expires_at = expires_at - interval '2 minutes',
         cooldown_until = cooldown_until - interval '2 minutes'
     WHERE staff_id = $1
       AND used = TRUE`,
    [faculty.id],
  );

  const cancellationCode = await requestCode(faculty);

  const cancellationLogin = await verifyCode(faculty, cancellationCode);

  assert.equal(cancellationLogin.statusCode, 200);

  assert.deepEqual(cancellationLogin.json(), {
    status: 'totp_required',
  });

  const cancellationCookie = cookieFrom(cancellationLogin, 'xie_totp_challenge');

  const cancellationToken = cancellationCookie.slice('xie_totp_challenge='.length);

  const challengeHash = digest(cancellationToken);

  const pendingChallenge = await client.query(
    `SELECT consumed_at
     FROM public.totp_challenges
     WHERE id_hash = $1 AND staff_id = $2`,
    [challengeHash, faculty.id],
  );

  assert.equal(pendingChallenge.rowCount, 1);
  assert.equal(pendingChallenge.rows[0].consumed_at, null);

  pass('Elevated faculty receives pending TOTP challenge');

  const cancellationLogout = await request('/logout', {
    method: 'POST',
    cookie: cancellationCookie,
  });

  assert.equal(cancellationLogout.statusCode, 200);

  const cancelledChallenge = await client.query(
    `SELECT consumed_at
     FROM public.totp_challenges
     WHERE id_hash = $1 AND staff_id = $2`,
    [challengeHash, faculty.id],
  );

  assert.equal(cancelledChallenge.rowCount, 1);
  assert(cancelledChallenge.rows[0].consumed_at instanceof Date);

  pass('Challenge-only logout persists cancellation');

  const cancellationSecret = decodeTotpSecret(encodedSecret);

  let cancellationTotp;

  try {
    cancellationTotp = generateTotpCode(cancellationSecret, totpStep(new Date()));
  } finally {
    cancellationSecret.fill(0);
  }

  const cancelledVerification = await request('/totp', {
    method: 'POST',
    cookie: cancellationCookie,
    payload: { code: cancellationTotp },
  });

  assert.equal(cancelledVerification.statusCode, 401);

  const cancelledSessions = await client.query(
    'SELECT count(*)::integer AS count FROM public.sessions WHERE staff_id = $1',
    [faculty.id],
  );

  assert.equal(cancelledSessions.rows[0].count, 0);

  pass('Cancelled challenge cannot create a session');

  // Exercise credential replacement while the previous browser
  // session is still valid, using only the existing synthetic fixtures.

  await client.query(
    `UPDATE public.staff
     SET role = 'faculty',
         totp_secret_encrypted = NULL
     WHERE id = $1`,
    [faculty.id],
  );

  await client.query(
    `UPDATE public.login_otps
     SET issued_at = issued_at - interval '2 minutes',
         expires_at = expires_at - interval '2 minutes',
         cooldown_until = cooldown_until - interval '2 minutes'
     WHERE staff_id = $1`,
    [faculty.id],
  );

  const originalCode = await requestCode(faculty);
  const originalLogin = await verifyCode(faculty, originalCode);

  assert.equal(originalLogin.statusCode, 200);

  const originalCookie = cookieFrom(originalLogin, 'xie_session');
  const originalToken = originalCookie.slice('xie_session='.length);

  await expectMe(originalCookie, faculty);

  pass('Valid browser session established for replacement');

  await client.query(
    `UPDATE public.login_otps
     SET issued_at = issued_at - interval '2 minutes',
         expires_at = expires_at - interval '2 minutes',
         cooldown_until = cooldown_until - interval '2 minutes'
     WHERE staff_id = $1
       AND used = TRUE`,
    [faculty.id],
  );

  const replacementCode = await requestCode(faculty);

  assert(runtimeDatabase);

  const syntheticFailure = new Error('Synthetic pre-commit authentication failure');

  let rollbackReached = false;
  let uncommittedSessionHash;

  const rollbackDatabase = {
    query: (text, values) => runtimeDatabase.query(text, values),

    transaction: (operation) =>
      runtimeDatabase.transaction(async (transaction) => {
        const result = await operation(transaction);

        assert.equal(result.status, 'authenticated');

        uncommittedSessionHash = digest(result.sessionToken);

        assert.notEqual(uncommittedSessionHash, digest(originalToken));

        const oldSession = await transaction.query(
          'SELECT id_hash FROM public.sessions WHERE id_hash = $1',
          [digest(originalToken)],
        );

        assert.equal(oldSession.rowCount, 0);

        const newSession = await transaction.query(
          'SELECT staff_id FROM public.sessions WHERE id_hash = $1',
          [uncommittedSessionHash],
        );

        assert.equal(newSession.rowCount, 1);
        assert.equal(newSession.rows[0].staff_id, faculty.id);

        const otp = await transaction.query('SELECT used FROM public.login_otps WHERE email = $1', [
          faculty.email,
        ]);

        assert.equal(otp.rowCount, 1);
        assert.equal(otp.rows[0].used, true);

        rollbackReached = true;

        throw syntheticFailure;
      }),
  };

  const rollbackCompletion = new AuthenticationCompletionService({
    database: rollbackDatabase,
    policy: loadAuthPolicy({}),
    otpSecret: security.OTP_HMAC_SECRET,
    encryptionKey: security.TOTP_ENC_KEY,

    // Rate-limit behavior is tested independently through
    // the real HTTP runtime and PostgreSQL repository.
    checkRateLimit: async () => ({ allowed: true }),
  });

  await assert.rejects(
    () =>
      rollbackCompletion.verifyCode(
        faculty.email,
        replacementCode,
        { ip: '127.0.0.1', userAgent: null },
        { sessionToken: originalToken },
      ),
    (error) => error === syntheticFailure,
  );

  assert.equal(rollbackReached, true);
  assert(uncommittedSessionHash);

  pass('Real authentication mutations reached the pre-commit boundary');

  await expectMe(originalCookie, faculty);

  const rolledBackSession = await client.query(
    'SELECT id_hash FROM public.sessions WHERE id_hash = $1',
    [uncommittedSessionHash],
  );

  assert.equal(rolledBackSession.rowCount, 0);

  const restoredOtp = await client.query(
    `SELECT used, attempts
     FROM public.login_otps
     WHERE email = $1`,
    [faculty.email],
  );

  assert.equal(restoredOtp.rowCount, 1);
  assert.equal(restoredOtp.rows[0].used, false);
  assert.equal(restoredOtp.rows[0].attempts, 0);

  pass('Authentication rollback restores session and OTP atomically');

  const replacementLogin = await verifyCode(faculty, replacementCode, originalCookie);

  assert.equal(replacementLogin.statusCode, 200);
  assert.equal(replacementLogin.json().status, 'authenticated');

  const replacementCookie = cookieFrom(replacementLogin, 'xie_session');

  assert.notEqual(replacementCookie, originalCookie);

  await expectMe(replacementCookie, faculty);

  assert.equal((await request('/me', { cookie: originalCookie })).statusCode, 401);

  const remainingSessions = await client.query(
    'SELECT id_hash FROM public.sessions WHERE staff_id = $1',
    [faculty.id],
  );

  assert.equal(remainingSessions.rowCount, 1);

  assert.equal(
    remainingSessions.rows[0].id_hash,
    digest(replacementCookie.slice('xie_session='.length)),
  );

  pass('Successful authentication replaces a still-valid browser session');

  const replacementLogout = await request('/logout', {
    method: 'POST',
    cookie: replacementCookie,
  });

  assert.equal(replacementLogout.statusCode, 200);

  assert.equal((await request('/me', { cookie: replacementCookie })).statusCode, 401);

  pass('Replacement session supports normal logout');

  console.log(`STAFF_AUTHENTICATION_CHECKS=${checks}`);
  console.log('LIVE_STAFF_AUTHENTICATION_PASSED');
} catch {
  console.error(`FAILED_AFTER_CHECK=${checks}`);
  console.error('LIVE_STAFF_AUTHENTICATION_FAILED');
  process.exitCode = 1;
} finally {
  messages.length = 0;

  try {
    await app?.close();
  } finally {
    await client.end();
  }
}
