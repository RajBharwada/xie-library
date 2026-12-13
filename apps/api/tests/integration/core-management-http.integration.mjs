import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

import { buildRuntimeApp } from '../../dist/runtime-app.js';
import { loadEnv } from '../../dist/config/env.js';
import { loadDatabaseEnv } from '../../dist/config/database-env.js';
import { loadSecurityEnv } from '../../dist/config/security-env.js';
import { loadAuthPolicy } from '../../dist/config/auth-policy.js';

import { createRuntimeAuthenticationFactory } from '../../dist/auth/runtime-authentication.js';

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

function readFixtureId(name) {
  const value = process.env[name];

  assert(
    typeof value === 'string' &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[0-9a-f]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value),
  );

  return value;
}

const librarianId = readFixtureId('XIE_FIXTURE_C_ID');
const kioskId = readFixtureId('XIE_FIXTURE_D_ID');

assert.equal(new Set([faculty.id, admin.id, librarianId, kioskId]).size, 4);

const librarian = {
  id: librarianId,
  xieId: `TEST-AUTH-${librarianId}`,
  email: `auth.${librarianId}@xavier.ac.in`,
  fullName: 'Synthetic Authentication Librarian',
  role: 'librarian',
};

const kioskCredential = randomBytes(32).toString('base64url');

const prefix = `CORE-HTTP-${kioskId}`;

const firstId = `${prefix}-001`;
const secondId = `${prefix}-002`;

const department = `Historical-${prefix}`;
const currentDepartment = `Current-${prefix}`;

const firstName = `Original ${prefix}`;
const currentName = `Updated ${prefix}`;
const secondName = `Second ${prefix}`;

const query = new URLSearchParams({
  from: '2026-12-13',
  to: '2026-12-13',
  department,
}).toString();

const reportingPaths = [
  `/api/visits?${query}`,
  `/api/people/${firstId}/visits?${query}`,
  ...[
    'summary',
    'daily',
    'department',
    'division',
    'hourly',
    'duration',
    'duration-distribution',
    'top-visitors',
  ].map((path) => `/api/analytics/${path}?${query}`),
];

const staffPaths = [`/api/people/search?q=${prefix}`, `/api/people/${firstId}`, ...reportingPaths];

async function get(path, headers = {}, status = 200) {
  const response = await app.inject({
    method: 'GET',
    url: path,
    headers,
  });

  assert.equal(response.statusCode, status);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers.pragma, 'no-cache');

  return response.json();
}

async function login(staff) {
  const code = await requestCode(staff);
  const response = await verifyCode(staff, code);

  assert.equal(response.statusCode, 200);

  if (staff.role === 'faculty') {
    assert.equal(response.json().status, 'authenticated');

    const cookie = cookieFrom(response, 'xie_session');

    await expectMe(cookie, staff);

    return cookie;
  }

  assert(staff.role === 'librarian' || staff.role === 'admin', 'Unexpected privileged staff role');

  assert.equal(response.json().status, 'totp_required');

  const challenge = cookieFrom(response, 'xie_totp_challenge');

  await get('/api/admin/settings', { cookie: challenge }, 401);

  await get(
    '/api/people/search?q=synthetic',
    {
      cookie: challenge,
    },
    401,
  );

  const secret = decodeTotpSecret(encodedSecret);

  let codeValue;

  try {
    codeValue = generateTotpCode(secret, totpStep(new Date()));
  } finally {
    secret.fill(0);
  }

  const completion = await request('/totp', {
    method: 'POST',
    cookie: challenge,
    payload: { code: codeValue },
  });

  assert.equal(completion.statusCode, 200);
  assert.equal(completion.json().status, 'authenticated');

  const cookie = cookieFrom(completion, 'xie_session');

  await expectMe(cookie, staff);

  return cookie;
}

async function insertReportingFixtures() {
  await client.query(
    `INSERT INTO public.people
       (xie_id, person_type, full_name, department, year, division)
     VALUES
       ($1, 'student', $2, $5, 1, 'A'),
       ($3, 'student', $4, $5, 1, 'A')`,
    [firstId, firstName, secondId, secondName, department],
  );

  await client.query(
    `INSERT INTO public.visits
       (xie_id, entry_at, exit_at, mode, source,
        auto_closed, person_type, department, year, division)
     VALUES
       ($1, '2026-12-13T04:00:00.123456Z',
        '2026-12-13T04:30:00.123456Z',
        'entry_exit', 'scan', FALSE, 'student', $3, 1, 'A'),
       ($1, '2026-12-13T04:00:00.123457Z',
        NULL, 'entry_only', 'scan', FALSE, 'student', $3, 1, 'A'),
       ($2, '2026-12-13T05:00:00Z',
        NULL, 'entry_exit', 'scan', FALSE, 'student', $3, 1, 'A')`,
    [firstId, secondId, department],
  );

  await client.query(
    `UPDATE public.people
        SET full_name = $2,
            department = $3,
            year = 2,
            division = 'B',
            updated_at = CURRENT_TIMESTAMP
      WHERE xie_id = $1`,
    [firstId, currentName, currentDepartment],
  );
}

try {
  await client.connect();

  const identity = await client.query('SELECT current_user, current_database()');

  assert.equal(identity.rows[0].current_user, 'library_app');
  assert.equal(identity.rows[0].current_database, 'xie_library');

  pass('Restricted application database identity');

  await client.query('BEGIN');

  try {
    await insertStaff(faculty);
    await insertStaff(
      librarian,
      encryptSecret(encodedSecret, security.TOTP_ENC_KEY, `staff-totp:${librarian.id}`),
    );

    await insertStaff(
      admin,
      encryptSecret(encodedSecret, security.TOTP_ENC_KEY, `staff-totp:${admin.id}`),
    );

    await client.query(
      `INSERT INTO public.kiosk_devices
         (id, name, token_hash, is_active)
       VALUES ($1, $2, $3, TRUE)`,
      [kioskId, prefix, digest(kioskCredential)],
    );

    await insertReportingFixtures();

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }

  pass('Owned synthetic fixtures committed atomically');

  app = await buildRuntimeApp(env, databaseEnv, logger, {
    authenticationFactory: createRuntimeAuthenticationFactory({
      policy: loadAuthPolicy({}),
      security,
      mailer,
      cooldownMs: 60_000,
    }),
  });

  pass('Real authenticated runtime initialized');

  for (const path of [...staffPaths, '/api/admin/settings', '/api/kiosk/settings']) {
    await get(path, {}, 401);
  }

  pass('All protected endpoints reject anonymous requests');

  const facultyCookie = await login(faculty);
  pass('Faculty authenticated using actual OTP');

  const librarianCookie = await login(librarian);
  pass('Librarian authenticated using actual OTP and TOTP');

  const adminCookie = await login(admin);
  pass('Administrator authenticated using actual OTP and TOTP');

  const facultyHeaders = { cookie: facultyCookie };
  const librarianHeaders = { cookie: librarianCookie };
  const adminHeaders = { cookie: adminCookie };

  const kioskHeaders = {
    authorization: `Bearer ${kioskCredential}`,
  };

  for (const [role, headers] of [
    ['faculty', facultyHeaders],
    ['librarian', librarianHeaders],
    ['admin', adminHeaders],
  ]) {
    for (const path of staffPaths) {
      await get(path, headers);
    }

    pass(`${role} can access all 12 staff endpoints`);
  }

  await get('/api/admin/settings', facultyHeaders, 403);
  await get('/api/admin/settings', librarianHeaders, 403);

  pass('Non-administrator staff cannot access admin settings');

  const settings = await get('/api/admin/settings', adminHeaders);

  assert.deepEqual(settings, {
    scanMode: 'entry_only',
    duplicateWindowEntryOnlySeconds: 600,
    duplicateWindowEntryExitSeconds: 60,
    closeTime: '16:30',
  });

  pass('Administrator reads persisted library settings');

  const kioskSettings = await get('/api/kiosk/settings', kioskHeaders);

  assert.deepEqual(kioskSettings, settings);

  pass('Authenticated kiosk reads kiosk settings');

  for (const path of [...staffPaths, '/api/admin/settings']) {
    await get(path, kioskHeaders, 401);
  }

  pass('Kiosk bearer credential cannot authenticate staff routes');

  for (const headers of [facultyHeaders, librarianHeaders, adminHeaders]) {
    await get('/api/kiosk/settings', headers, 401);
  }

  pass('Staff cookies cannot authenticate kiosk routes');

  const seen = await client.query(
    `SELECT last_seen IS NOT NULL AS seen
       FROM public.kiosk_devices
      WHERE id = $1`,
    [kioskId],
  );

  assert.equal(seen.rows[0].seen, true);

  pass('Kiosk settings authentication persists device activity');

  const search = await get(`/api/people/search?q=${prefix}&limit=1`, facultyHeaders);

  assert.equal(search.people.length, 1);
  assert.equal(search.people[0].xieId, firstId);
  assert(search.nextCursor);

  const secondPage = await get(
    `/api/people/search?q=${prefix}&limit=1&cursor=${encodeURIComponent(search.nextCursor)}`,
    facultyHeaders,
  );

  assert.equal(secondPage.people.length, 1);
  assert.equal(secondPage.people[0].xieId, secondId);
  assert.equal(secondPage.nextCursor, null);

  pass('People pagination preserves stable ordering');

  await get(
    `/api/people/search?q=Different&cursor=${encodeURIComponent(search.nextCursor)}`,
    facultyHeaders,
    400,
  );

  pass('People cursor is bound to its original query');

  const profile = await get(`/api/people/${firstId}`, facultyHeaders);

  assert.equal(profile.person.fullName, currentName);
  assert.equal(profile.person.department, currentDepartment);
  assert.equal(profile.person.year, 2);
  assert.equal(profile.person.division, 'B');

  pass('Person profile reflects current identity attributes');

  const history = await get(`/api/people/${firstId}/visits?${query}`, facultyHeaders);

  assert.equal(history.visits.length, 2);

  for (const visit of history.visits) {
    assert.equal(visit.fullName, currentName);
    assert.equal(visit.department, department);
    assert.equal(visit.year, 1);
    assert.equal(visit.division, 'A');
  }

  assert.equal(history.visits[0].entryAt, '2026-12-13T04:00:00.123457Z');
  assert.equal(history.visits[1].entryAt, '2026-12-13T04:00:00.123456Z');

  pass('Historical snapshots and microsecond ordering preserved over HTTP');

  const globalHistory = await get(`/api/visits?${query}`, facultyHeaders);

  assert.equal(globalHistory.visits.length, 3);

  pass('Global reporting filters use historical department');

  const firstVisitPage = await get(
    `/api/people/${firstId}/visits?${query}&limit=1`,
    facultyHeaders,
  );

  assert.equal(firstVisitPage.visits.length, 1);
  assert.equal(firstVisitPage.visits[0].entryAt, '2026-12-13T04:00:00.123457Z');
  assert(firstVisitPage.nextCursor);

  const visitCursor = encodeURIComponent(firstVisitPage.nextCursor);

  const secondVisitPage = await get(
    `/api/people/${firstId}/visits?${query}&limit=1&cursor=${visitCursor}`,
    facultyHeaders,
  );

  assert.equal(secondVisitPage.visits.length, 1);
  assert.equal(secondVisitPage.visits[0].entryAt, '2026-12-13T04:00:00.123456Z');
  assert.equal(secondVisitPage.nextCursor, null);

  await get(
    `/api/people/${secondId}/visits?${query}&limit=1&cursor=${visitCursor}`,
    facultyHeaders,
    400,
  );

  pass('Signed HTTP visit pagination preserves microseconds and person scope');

  const summary = await get(`/api/analytics/summary?${query}`, facultyHeaders);

  assert.deepEqual(summary, {
    totalVisits: 3,
    uniqueVisitors: 2,
    studentVisits: 3,
    facultyVisits: 0,
    averageDurationMinutes: 30,
  });

  pass('HTTP analytics summary matches deterministic PostgreSQL fixtures');

  const daily = await get(`/api/analytics/daily?${query}`, librarianHeaders);

  assert.equal(daily.daily.length, 1);
  assert.equal(daily.daily[0].date, '2026-12-13');
  assert.equal(daily.daily[0].totalVisits, 3);
  assert.equal(daily.daily[0].uniqueVisitors, 2);

  pass('Daily reporting uses IST reporting date');

  const departments = await get(`/api/analytics/department?${query}`, librarianHeaders);

  assert.equal(departments.departments.length, 1);
  assert.equal(departments.departments[0].department, department);
  assert.equal(departments.departments[0].totalVisits, 3);

  pass('Department analytics preserve historical classification');

  const divisions = await get(`/api/analytics/division?${query}`, adminHeaders);

  assert.deepEqual(divisions.divisions, [
    {
      department,
      year: 1,
      division: 'A',
      totalVisits: 3,
      uniqueVisitors: 2,
    },
  ]);

  pass('Division analytics preserve historical academic attributes');

  const hourly = await get(`/api/analytics/hourly?${query}`, adminHeaders);

  assert.equal(hourly.hours.length, 24);

  for (const hour of hourly.hours) {
    assert.equal(hour.totalVisits, hour.hour === 9 ? 2 : hour.hour === 10 ? 1 : 0);
  }

  for (const hour of hourly.hours) {
    assert.equal(hour.uniqueVisitors, hour.hour === 9 || hour.hour === 10 ? 1 : 0);
    assert.equal(hour.studentVisits, hour.totalVisits);
    assert.equal(hour.facultyVisits, 0);
  }

  pass('Hourly analytics preserve IST hour boundaries');

  const duration = await get(`/api/analytics/duration?${query}`, adminHeaders);

  const expectedDuration = {
    totalVisits: 3,
    entryOnlyVisits: 1,
    completedVisits: 1,
    openVisits: 1,
    autoClosedVisits: 0,
    averageDurationMinutes: 30,
    minimumDurationMinutes: 30,
    maximumDurationMinutes: 30,
  };

  assert.deepEqual(duration, expectedDuration);

  pass('Duration excludes visits without a recorded exit');

  const distribution = await get(`/api/analytics/duration-distribution?${query}`, adminHeaders);

  assert.deepEqual(distribution, {
    ...expectedDuration,
    distribution: ['under_15', '15_to_30', '30_to_60', '60_to_120', '120_to_240', '240_plus'].map(
      (bucket) => ({
        bucket,
        visitCount: bucket === '30_to_60' ? 1 : 0,
      }),
    ),
  });

  pass('Exact HTTP duration distribution and 30-minute boundary');

  const top = await get(`/api/analytics/top-visitors?${query}`, adminHeaders);

  assert.equal(top.visitors.length, 2);

  assert.deepEqual(top.visitors[0], {
    xieId: firstId,
    fullName: currentName,
    totalVisits: 2,
  });

  assert.deepEqual(top.visitors[1], {
    xieId: secondId,
    fullName: secondName,
    totalVisits: 1,
  });

  pass('Top visitors combine historical counts with current names');

  for (const cookie of [facultyCookie, librarianCookie, adminCookie]) {
    const logout = await request('/logout', {
      method: 'POST',
      cookie,
    });

    assert.equal(logout.statusCode, 200);

    await get(staffPaths[0], { cookie }, 401);
  }

  pass('Logout revokes access to core management endpoints');

  await client.query('UPDATE public.kiosk_devices SET is_active = FALSE WHERE id = $1', [kioskId]);

  await get('/api/kiosk/settings', kioskHeaders, 401);

  pass('Revoked kiosk loses access to settings');

  console.log(`CORE_HTTP_RUNTIME_CHECKS=${checks}`);
  console.log('LIVE_CORE_HTTP_RUNTIME_PASSED');
} catch (error) {
  const failureLocation =
    error instanceof Error
      ? error.stack?.match(/core-management-http\.integration\.mjs:(\d+):(\d+)/)
      : undefined;

  if (failureLocation) {
    console.error(`CORE_HTTP_FAILURE_LINE=${failureLocation[1]}`);
    console.error(`CORE_HTTP_FAILURE_COLUMN=${failureLocation[2]}`);
  }

  console.error(
    `CORE_HTTP_FAILURE_KIND=${error instanceof assert.AssertionError ? 'ASSERTION' : 'RUNTIME'}`,
  );
  console.error(`FAILED_AFTER_CHECK=${checks}`);
  console.error('LIVE_CORE_HTTP_RUNTIME_FAILED');
  process.exitCode = 1;
} finally {
  messages.length = 0;

  try {
    await app?.close();
  } finally {
    await client.end();
  }
}
