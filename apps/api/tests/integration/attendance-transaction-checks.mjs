import { runCandidateAttendanceChecks } from './attendance-candidate-checks.mjs';

import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';

import { AttendanceScanProcessingService } from '../../dist/attendance/scan-processing.service.js';

import { createDatabase } from '../../dist/lib/database/database.js';

import { loadDatabaseEnv } from '../../dist/config/database-env.js';

export async function runAttendanceTransactionChecks({
  client,
  deviceId,
  credential,
  secondDeviceId,
  secondCredential,
  pass,
}) {
  assert.equal(process.env.DB_INTEGRATION_TEST, 'schema-test');
  assert.equal(process.env.NODE_ENV, 'test');

  const identity = await client.query(`
    SELECT
      current_user AS role,
      current_database() AS database
  `);

  assert.deepEqual(identity.rows, [
    {
      role: 'library_app',
      database: 'xie_library',
    },
  ]);

  const personId = `TX-${deviceId}`;
  const secondPersonId = `TX-${secondDeviceId}`;

  const department = 'Computer Engineering';

  const logger = {
    error() {},
    warn() {},
    info() {},
    debug() {},
  };

  const database = createDatabase(loadDatabaseEnv(process.env), logger);

  const hash = (value) => createHash('sha256').update(value, 'utf8').digest('hex');

  const baseTime = Date.now() - 600_000;

  const timestamp = (offset) => new Date(baseTime + offset).toISOString();

  const request = (barcode, offset) => ({
    scanId: randomUUID(),
    barcode,
    scannedAt: timestamp(offset),
  });

  const input = (scan, id = deviceId, token = credential) => ({
    deviceId: id,
    credentialHash: hash(token),
    request: scan,
    receivedAt: new Date().toISOString(),
  });

  const displayPerson = {
    firstName: 'Integration',
    department,
  };

  // TEST ONLY:
  // This policy verifies transaction mechanics.
  // It does not define production duplicate windows,
  // attendance chronology or automatic closure rules.
  const testPolicy = {
    evaluate(context) {
      assert.ok(context.person);
      assert.equal(context.person.isActive, true);

      if (context.openVisit !== null) {
        return {
          mutation: {
            kind: 'exit',
            visitId: context.openVisit.id,
          },
          response: {
            outcome: 'GOODBYE',
            attendanceAction: 'EXIT',
            person: displayPerson,
            scannedAt: context.request.scannedAt,
          },
        };
      }

      if (context.latestVisit !== null) {
        return {
          mutation: { kind: 'none' },
          response: {
            outcome: 'ALREADY_LOGGED',
            person: displayPerson,
            scannedAt: context.request.scannedAt,
          },
        };
      }

      return {
        mutation: {
          kind: 'entry',
          mode: context.settings.scanMode,
        },
        response: {
          outcome: 'WELCOME',
          attendanceAction: 'ENTRY',
          person: displayPerson,
          scannedAt: context.request.scannedAt,
        },
      };
    },
  };

  async function visits(identifier) {
    const result = await client.query(
      `SELECT
         id::text AS id,
         mode,
         exit_at,
         auto_closed,
         person_type,
         department,
         year,
         division
       FROM public.visits
       WHERE xie_id = $1
       ORDER BY id`,
      [identifier],
    );

    return result.rows;
  }

  async function persisted(id, scanId) {
    const result = await client.query(
      `SELECT http_status, response
       FROM public.kiosk_scan_requests
       WHERE device_id = $1 AND scan_id = $2`,
      [id, scanId],
    );

    return result.rows;
  }

  async function insertPerson(identifier) {
    const result = await client.query(
      `INSERT INTO public.people (
         xie_id,
         full_name,
         person_type,
         department,
         year,
         division,
         is_active
       )
       VALUES (
         $1,
         'Integration Student',
         'student',
         $2,
         1,
         'A',
         TRUE
       )`,
      [identifier, department],
    );

    assert.equal(result.rowCount, 1);
  }

  let diagnosticPhase = 'INITIALIZATION';
  let successfulMutations = 0;
  let injectedFailures = 0;

  try {
    await database.initialize();

    await insertPerson(personId);
    await insertPerson(secondPersonId);

    pass('Synthetic attendance people created using restricted role');

    const service = new AttendanceScanProcessingService(database, testPolicy);

    const entryScan = request(personId, 1000);

    const entry = await service.process(input(entryScan));

    assert.equal(entry.kind, 'processed');
    assert.equal(entry.response.outcome, 'WELCOME');

    const entryVisits = await visits(personId);

    assert.equal(entryVisits.length, 1);
    assert.equal(entryVisits[0].mode, 'entry_only');
    assert.equal(entryVisits[0].exit_at, null);
    assert.equal(entryVisits[0].auto_closed, false);
    assert.equal(entryVisits[0].person_type, 'student');
    assert.equal(entryVisits[0].department, department);
    assert.equal(entryVisits[0].year, 1);
    assert.equal(entryVisits[0].division, 'A');

    assert.deepEqual(await persisted(deviceId, entryScan.scanId), [
      {
        http_status: 200,
        response: entry.response,
      },
    ]);

    pass('Entry and idempotency response committed atomically');

    const replay = await service.process(input(entryScan));

    assert.equal(replay.kind, 'replay');
    assert.deepEqual(replay.response, entry.response);
    assert.deepEqual(await visits(personId), entryVisits);

    pass('Successful entry replay does not create another visit');

    const conflict = await service.process(
      input({
        ...entryScan,
        scannedAt: timestamp(2000),
      }),
    );

    assert.equal(conflict.kind, 'conflict');
    assert.deepEqual(await visits(personId), entryVisits);

    pass('Conflicting entry payload cannot modify attendance');

    // Inject a failure AFTER the visit mutation but BEFORE
    // the idempotency INSERT can commit.
    diagnosticPhase = 'ENTRY_ROLLBACK';

    const failingDatabase = {
      transaction(operation) {
        return database.transaction((transaction) =>
          operation({
            async query(sql, values) {
              if (/INSERT\s+INTO\s+public\.kiosk_scan_requests\b/i.test(sql)) {
                const error = new Error('TEST_ONLY_IDEMPOTENCY_INSERT_FAILURE');

                injectedFailures += 1;
                throw error;
              }

              const result = await transaction.query(sql, values);

              if (/(?:INSERT\s+INTO|UPDATE)\s+public\.visits\b/i.test(sql)) {
                assert.equal(result.rowCount, 1);
                successfulMutations += 1;
              }

              return result;
            },
          }),
        );
      },
    };

    const failingService = new AttendanceScanProcessingService(failingDatabase, testPolicy);

    const rollbackScan = request(secondPersonId, 3000);

    await assert.rejects(
      () => failingService.process(input(rollbackScan)),
      (error) => error instanceof Error && error.message === 'TEST_ONLY_IDEMPOTENCY_INSERT_FAILURE',
    );

    console.log(`ENTRY_ROLLBACK_MUTATIONS=${successfulMutations}`);
    console.log(`ENTRY_ROLLBACK_INJECTED_FAILURES=${injectedFailures}`);

    diagnosticPhase = 'ENTRY_ROLLBACK_MUTATION_COUNT';

    assert.equal(successfulMutations, 1);
    diagnosticPhase = 'ENTRY_ROLLBACK_FAILURE_COUNT';

    assert.equal(injectedFailures, 1);

    diagnosticPhase = 'ENTRY_ROLLBACK_PERSISTED_VISITS';

    assert.equal((await visits(secondPersonId)).length, 0);

    assert.equal((await persisted(deviceId, rollbackScan.scanId)).length, 0);

    pass('Idempotency persistence failure rolls back visit insertion');

    diagnosticPhase = 'CROSS_DEVICE_ENTRY_CONTENTION';

    const competingScan = request(secondPersonId, 3500);

    const [retry, competing] = await Promise.all([
      service.process(input(rollbackScan)),
      service.process(input(competingScan, secondDeviceId, secondCredential)),
    ]);

    assert.equal(retry.kind, 'processed');
    assert.equal(competing.kind, 'processed');

    assert.deepEqual([retry.response.outcome, competing.response.outcome].sort(), [
      'ALREADY_LOGGED',
      'WELCOME',
    ]);

    assert.equal((await visits(secondPersonId)).length, 1);

    assert.equal((await persisted(deviceId, rollbackScan.scanId)).length, 1);

    assert.equal((await persisted(secondDeviceId, competingScan.scanId)).length, 1);

    pass('Rolled-back scan retry and competing device serialize to one entry');

    // A distinct scan from another device must observe
    // the attendance state committed by the first device.
    diagnosticPhase = 'CROSS_DEVICE_COMMITTED_STATE';

    const duplicate = request(personId, 4000);

    const crossDevice = await service.process(input(duplicate, secondDeviceId, secondCredential));

    assert.equal(crossDevice.kind, 'processed');
    assert.equal(crossDevice.response.outcome, 'ALREADY_LOGGED');

    assert.equal((await visits(personId)).length, 1);

    pass('Cross-device scan observes committed attendance state');

    // Seed a historical open visit using the restricted role.
    // Production settings remain unchanged.
    diagnosticPhase = 'HISTORICAL_OPEN_VISIT_FIXTURE';

    const open = await client.query(
      `INSERT INTO public.visits (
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
         $1,
         $2::timestamptz,
         'entry_exit',
         'scan',
         'student',
         $3,
         1,
         'A'
       )
       RETURNING id::text AS id`,
      [personId, timestamp(5000), department],
    );

    assert.equal(open.rowCount, 1);

    const openId = open.rows[0].id;

    diagnosticPhase = 'EXIT_ROLLBACK';

    const exitScan = request(personId, 6000);

    await assert.rejects(
      () => failingService.process(input(exitScan)),
      (error) => error instanceof Error && error.message === 'TEST_ONLY_IDEMPOTENCY_INSERT_FAILURE',
    );

    const afterFailedExit = (await visits(personId)).find((visit) => visit.id === openId);

    console.log(`EXIT_ROLLBACK_MUTATIONS=${successfulMutations}`);
    console.log(`EXIT_ROLLBACK_INJECTED_FAILURES=${injectedFailures}`);

    diagnosticPhase = 'EXIT_ROLLBACK_MUTATION_COUNT';

    assert.equal(successfulMutations, 2);
    assert.equal(injectedFailures, 2);

    assert.equal(afterFailedExit.exit_at, null);

    assert.equal((await persisted(deviceId, exitScan.scanId)).length, 0);

    pass('Failed idempotency persistence rolls back exit update');

    diagnosticPhase = 'EXIT_COMMIT';

    const exit = await service.process(input(exitScan));

    assert.equal(exit.kind, 'processed');
    assert.equal(exit.response.outcome, 'GOODBYE');

    const closed = (await visits(personId)).find((visit) => visit.id === openId);

    assert.equal(closed.exit_at.toISOString(), exitScan.scannedAt);

    assert.equal(closed.auto_closed, false);

    assert.deepEqual(await persisted(deviceId, exitScan.scanId), [
      {
        http_status: 200,
        response: exit.response,
      },
    ]);

    pass('Exit update and idempotency response commit atomically');

    diagnosticPhase = 'EXIT_REPLAY';

    const exitReplay = await service.process(input(exitScan));

    assert.equal(exitReplay.kind, 'replay');
    assert.deepEqual(exitReplay.response, exit.response);
    assert.equal((await visits(personId)).length, 2);

    pass('Successful exit replay preserves completed attendance');

    diagnosticPhase = 'IDENTICAL_REQUEST_CONCURRENCY';

    const concurrentScan = request(secondPersonId, 7000);

    const concurrent = await Promise.all(
      Array.from({ length: 6 }, () => service.process(input(concurrentScan))),
    );

    assert.equal(concurrent.filter((result) => result.kind === 'processed').length, 1);

    assert.equal(concurrent.filter((result) => result.kind === 'replay').length, 5);

    assert.equal((await persisted(deviceId, concurrentScan.scanId)).length, 1);

    assert.equal((await visits(secondPersonId)).length, 1);

    pass('Concurrent identical requests persist exactly once');

    diagnosticPhase = 'TRANSACTIONAL_CREDENTIAL_REJECTION';

    const revoked = await service.process({
      ...input(request(personId, 8000)),
      credentialHash: '0'.repeat(64),
    });

    assert.equal(revoked.kind, 'unauthenticated');

    pass('Transactional credential check rejects invalid ownership');

    diagnosticPhase = 'CANDIDATE_OPERATIONAL_ACCEPTANCE';

    await runCandidateAttendanceChecks({
      database,
      client,
      personId,
      secondPersonId,
      deviceId,
      secondDeviceId,
      credential,
      secondCredential,
      input,
    });

    console.log('LIVE_ATTENDANCE_TRANSACTION_CHECKS_PASSED');
  } catch (error) {
    console.log(`TRANSACTION_FAILURE_PHASE=${diagnosticPhase}`);

    const category =
      error instanceof assert.AssertionError
        ? 'ASSERTION'
        : error instanceof TypeError
          ? 'TYPE_ERROR'
          : 'RUNTIME_ERROR';

    console.log(`TRANSACTION_FAILURE_CATEGORY=${category}`);

    // Report only allowlisted source locations.
    // Never print raw error messages or complete stacks.
    if (error instanceof Error && typeof error.stack === 'string') {
      const locations = error.stack.matchAll(
        /\/app\/apps\/api\/(?:tests\/integration|dist\/attendance)\/(?:[a-zA-Z0-9_-]+\/)*([a-zA-Z0-9_.-]+\.(?:mjs|js)):(\d+):(\d+)/g,
      );

      for (const location of locations) {
        console.log(`TRANSACTION_FAILURE_LOCATION=${location[1]}:${location[2]}:${location[3]}`);
      }
    }

    console.log(`SUCCESSFUL_MUTATIONS=${successfulMutations}`);
    console.log(`INJECTED_FAILURES=${injectedFailures}`);

    if (error instanceof assert.AssertionError) {
      if (typeof error.actual === 'number') {
        console.log(`ASSERTION_ACTUAL_NUMBER=${error.actual}`);
      }

      if (typeof error.expected === 'number') {
        console.log(`ASSERTION_EXPECTED_NUMBER=${error.expected}`);
      }
    }

    throw error;
  } finally {
    await database.close();
  }
}
