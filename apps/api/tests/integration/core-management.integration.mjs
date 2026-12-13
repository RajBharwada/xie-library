import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

import { createCoreManagement } from '../../dist/core-management/runtime-core-management.js';

import { PostgresAttendanceSettingsRepository } from '../../dist/attendance/repositories/settings.repository.js';

import { LibrarySettingsSchema } from '@xie-library/shared';

assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.DB_INTEGRATION_TEST, 'schema-test');

const databaseUrl = process.env.DATABASE_URL;

assert(databaseUrl);

const target = new URL(databaseUrl);

assert.equal(target.username, 'library_app');
assert.equal(target.hostname, 'postgres');
assert.equal(target.pathname, '/xie_library');

const client = new pg.Client({
  connectionString: databaseUrl,
  connectionTimeoutMillis: 5000,
  statement_timeout: 10000,
});

const prefix = `CORE-${randomUUID()}`;

const firstId = `${prefix}-001`;
const secondId = `${prefix}-002`;

const department = `Historical-${prefix}`;
const currentDepartment = `Current-${prefix}`;

const originalName = `Original ${prefix}`;
const currentName = `Updated ${prefix}`;

const date = '2026-12-13';

const query = {
  from: date,
  to: date,
};

let connected = false;
let transactionStarted = false;
let checks = 0;

function pass(message) {
  checks++;
  console.log(`PASS ${checks}: ${message}`);
}

async function insertPerson(id, name) {
  await client.query(
    `
      INSERT INTO public.people (
        xie_id,
        person_type,
        full_name,
        department,
        year,
        division
      )
      VALUES ($1, 'student', $2, $3, 1, 'A')
    `,
    [id, name, department],
  );
}

async function insertVisit(id, entryAt, exitAt, mode) {
  await client.query(
    `
      INSERT INTO public.visits (
        xie_id,
        entry_at,
        exit_at,
        mode,
        source,
        auto_closed,
        person_type,
        department,
        year,
        division
      )
      VALUES (
        $1,
        $2::timestamptz,
        $3::timestamptz,
        $4,
        'scan',
        FALSE,
        'student',
        $5,
        1,
        'A'
      )
    `,
    [id, entryAt, exitAt, mode, department],
  );
}

async function main() {
  await client.connect();
  connected = true;

  const identity = await client.query(`
    SELECT
      current_user AS role,
      current_database() AS database
  `);

  assert.equal(identity.rows[0].role, 'library_app');

  assert.equal(identity.rows[0].database, 'xie_library');

  pass('Restricted PostgreSQL identity verified');

  await client.query('BEGIN');
  transactionStarted = true;

  await client.query(`
    SET LOCAL idle_in_transaction_session_timeout = '30s'
  `);

  const database = {
    query: (sql, parameters) => client.query(sql, parameters),
  };

  const core = createCoreManagement(database, {
    SESSION_SECRET: '11'.repeat(32),
  });

  const people = core.peopleDirectory;
  const visits = core.reporting.visits;
  const analytics = core.reporting.analytics;

  await insertPerson(firstId, originalName);

  await insertPerson(secondId, `Second ${prefix}`);

  pass('Synthetic people inserted using restricted role');

  await insertVisit(
    firstId,
    '2026-12-13T04:00:00.123456Z',
    '2026-12-13T04:30:00.123456Z',
    'entry_exit',
  );

  await insertVisit(firstId, '2026-12-13T04:00:00.123457Z', null, 'entry_only');

  await insertVisit(secondId, '2026-12-13T05:00:00Z', null, 'entry_exit');

  pass('Completed, entry-only and open visits inserted');

  const firstPage = await people.search({
    q: prefix,
    limit: 1,
  });

  assert.equal(firstPage.people.length, 1);
  assert.equal(firstPage.people[0].xieId, firstId);
  assert(firstPage.nextCursor);

  pass('People search returns ordered first page');

  const secondPage = await people.search({
    q: prefix,
    limit: 1,
    cursor: firstPage.nextCursor,
  });

  assert.equal(secondPage.people.length, 1);
  assert.equal(secondPage.people[0].xieId, secondId);
  assert.equal(secondPage.nextCursor, null);

  pass('Signed people cursor returns remaining page');

  await assert.rejects(() =>
    people.search({
      q: 'different-search',
      limit: 1,
      cursor: firstPage.nextCursor,
    }),
  );

  pass('People cursor cannot be reused across searches');

  const profile = await people.getProfile({
    xieId: firstId,
  });

  assert.equal(profile.person.xieId, firstId);
  assert.equal(profile.person.fullName, originalName);

  pass('Person profile resolves through PostgreSQL');

  await client.query(
    `
      UPDATE public.people
      SET
        full_name = $2,
        department = $3,
        year = 2,
        division = 'B'
      WHERE xie_id = $1
    `,
    [firstId, currentName, currentDepartment],
  );

  const updated = await people.getProfile({
    xieId: firstId,
  });

  assert.equal(updated.person.fullName, currentName);
  assert.equal(updated.person.department, currentDepartment);
  assert.equal(updated.person.year, 2);
  assert.equal(updated.person.division, 'B');

  pass('Directory reflects current person attributes');

  const history = await visits.listForPerson({ xieId: firstId }, { ...query, limit: 10 });

  assert.equal(history.visits.length, 2);

  for (const visit of history.visits) {
    assert.equal(visit.xieId, firstId);
    assert.equal(visit.fullName, currentName);
    assert.equal(visit.department, department);
    assert.equal(visit.year, 1);
    assert.equal(visit.division, 'A');
  }

  pass('Visit snapshots remain historical while names are current');

  assert.notEqual(history.visits[0].entryAt, history.visits[1].entryAt);

  assert(history.visits[0].entryAt.includes('123457'));

  assert(history.visits[1].entryAt.includes('123456'));

  pass('Visit ordering preserves microsecond precision');

  const visitPageOne = await visits.listForPerson({ xieId: firstId }, { ...query, limit: 1 });

  assert.equal(visitPageOne.visits.length, 1);
  assert(visitPageOne.nextCursor);

  const visitPageTwo = await visits.listForPerson(
    { xieId: firstId },
    {
      ...query,
      limit: 1,
      cursor: visitPageOne.nextCursor,
    },
  );

  assert.equal(visitPageTwo.visits.length, 1);

  assert.notEqual(visitPageOne.visits[0].id, visitPageTwo.visits[0].id);

  assert.equal(visitPageTwo.nextCursor, null);

  pass('Visit pagination preserves distinct microsecond records');

  await assert.rejects(() =>
    visits.listForPerson(
      { xieId: secondId },
      {
        ...query,
        limit: 1,
        cursor: visitPageOne.nextCursor,
      },
    ),
  );

  pass('Visit cursor cannot cross person boundaries');

  const globalHistory = await visits.list({
    ...query,
    department,
    limit: 10,
  });

  assert.equal(globalHistory.visits.length, 3);

  pass('Global visit history respects historical department');

  const filters = {
    ...query,
    department,
  };

  const breakdown = {
    totalVisits: 3,
    uniqueVisitors: 2,
    studentVisits: 3,
    facultyVisits: 0,
  };

  const emptyBreakdown = {
    totalVisits: 0,
    uniqueVisitors: 0,
    studentVisits: 0,
    facultyVisits: 0,
  };

  const duration = {
    totalVisits: 3,
    entryOnlyVisits: 1,
    completedVisits: 1,
    openVisits: 1,
    autoClosedVisits: 0,
    averageDurationMinutes: 30,
    minimumDurationMinutes: 30,
    maximumDurationMinutes: 30,
  };

  assert.deepEqual(await analytics.summary(filters), {
    ...breakdown,
    averageDurationMinutes: 30,
  });

  pass('Exact analytics summary');

  assert.deepEqual(await analytics.daily(filters), {
    daily: [
      {
        date,
        ...breakdown,
      },
    ],
  });

  pass('Exact daily analytics');

  assert.deepEqual(await analytics.department(filters), {
    departments: [
      {
        department,
        ...breakdown,
      },
    ],
  });

  pass('Exact historical department analytics');

  assert.deepEqual(await analytics.division(filters), {
    divisions: [
      {
        department,
        year: 1,
        division: 'A',
        totalVisits: 3,
        uniqueVisitors: 2,
      },
    ],
  });

  pass('Exact historical division analytics');

  assert.deepEqual(await analytics.hourly(filters), {
    hours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      ...(hour === 9
        ? {
            totalVisits: 2,
            uniqueVisitors: 1,
            studentVisits: 2,
            facultyVisits: 0,
          }
        : hour === 10
          ? {
              totalVisits: 1,
              uniqueVisitors: 1,
              studentVisits: 1,
              facultyVisits: 0,
            }
          : emptyBreakdown),
    })),
  });

  pass('Exact IST hourly analytics and zero-filled buckets');

  assert.deepEqual(await analytics.duration(filters), duration);

  pass('Exact duration classifications and statistics');

  const buckets = ['under_15', '15_to_30', '30_to_60', '60_to_120', '120_to_240', '240_plus'];

  assert.deepEqual(await analytics.durationDistribution(filters), {
    ...duration,
    distribution: buckets.map((bucket) => ({
      bucket,
      visitCount: bucket === '30_to_60' ? 1 : 0,
    })),
  });

  pass('Exact duration distribution and 30-minute boundary');

  const expectedVisitors = [
    {
      xieId: firstId,
      fullName: currentName,
      totalVisits: 2,
    },
    {
      xieId: secondId,
      fullName: `Second ${prefix}`,
      totalVisits: 1,
    },
  ];

  assert.deepEqual(await analytics.topVisitors(filters), {
    visitors: expectedVisitors,
  });

  pass('Exact top visitors with current person names');

  assert.deepEqual(
    await analytics.topVisitors({
      ...filters,
      limit: 1,
    }),
    {
      visitors: expectedVisitors.slice(0, 1),
    },
  );

  pass('Top visitor limit');

  assert.deepEqual(
    await analytics.summary({
      ...query,
      department: currentDepartment,
    }),
    {
      ...emptyBreakdown,
      averageDurationMinutes: null,
    },
  );

  pass('Current department does not rewrite historical reporting');

  assert.deepEqual(
    await analytics.summary({
      ...filters,
      personType: 'faculty',
    }),
    {
      ...emptyBreakdown,
      averageDurationMinutes: null,
    },
  );

  pass('Faculty filter excludes student visits');

  assert.deepEqual(
    await analytics.duration({
      ...filters,
      mode: 'entry_only',
    }),
    {
      totalVisits: 1,
      entryOnlyVisits: 1,
      completedVisits: 0,
      openVisits: 0,
      autoClosedVisits: 0,
      averageDurationMinutes: null,
      minimumDurationMinutes: null,
      maximumDurationMinutes: null,
    },
  );

  pass('Entry-only mode excludes duration statistics');

  assert.deepEqual(
    await analytics.duration({
      ...filters,
      mode: 'entry_exit',
    }),
    {
      ...duration,
      totalVisits: 2,
      entryOnlyVisits: 0,
    },
  );

  pass('Entry-exit mode excludes entry-only visits');

  assert.deepEqual(
    await analytics.summary({
      ...filters,
      year: 2,
    }),
    {
      ...emptyBreakdown,
      averageDurationMinutes: null,
    },
  );

  pass('Academic year filter uses historical snapshots');

  const settings = new PostgresAttendanceSettingsRepository(database);

  const storedSettings = await settings.read();

  assert(LibrarySettingsSchema.safeParse(storedSettings).success);

  pass('Stored library settings satisfy shared contract');

  const permissions = await client.query(`
    SELECT
      has_table_privilege(
        current_user,
        'public.people',
        'SELECT'
      ) AS people_read,

      has_table_privilege(
        current_user,
        'public.visits',
        'SELECT'
      ) AS visits_read,

      has_table_privilege(
        current_user,
        'public.settings',
        'SELECT'
      ) AS settings_read,

      has_column_privilege(
        current_user,
        'public.settings',
        'value',
        'UPDATE'
      ) AS settings_value_update,

      has_column_privilege(
        current_user,
        'public.settings',
        'key',
        'UPDATE'
      ) AS settings_key_update
  `);

  assert.deepEqual(permissions.rows[0], {
    people_read: true,
    visits_read: true,
    settings_read: true,
    settings_value_update: true,
    settings_key_update: false,
  });

  pass('Core read permissions and settings column boundary verified');
}

try {
  await main();
} catch {
  console.error(`FAILED_AFTER_CHECK=${checks}`);
  console.error('LIVE_CORE_MANAGEMENT_FAILED');
  process.exitCode = 1;
} finally {
  try {
    if (transactionStarted) {
      await client.query('ROLLBACK');

      const remaining = await client.query(
        `
          SELECT count(*)::integer AS count
          FROM public.people
          WHERE xie_id = ANY($1::text[])
        `,
        [[firstId, secondId]],
      );

      assert.equal(remaining.rows[0].count, 0);

      console.log('CORE_FIXTURE_ROLLBACK_VERIFIED');
    }
  } catch {
    console.error('CORE_FIXTURE_ROLLBACK_FAILED');
    process.exitCode = 1;
  } finally {
    if (connected) {
      await client.end();
    }
  }
}

if (!process.exitCode) {
  console.log(`CORE_MANAGEMENT_CHECKS=${checks}`);
  console.log('LIVE_CORE_MANAGEMENT_PASSED');
}
