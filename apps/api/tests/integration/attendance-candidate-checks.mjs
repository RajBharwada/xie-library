import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { CandidateOperationalAttendancePolicy } from '../../dist/attendance/candidate-operational-policy.js';

import { IdentifierAttendancePolicy } from '../../dist/attendance/identifier-policy.js';

import { AttendanceScanProcessingService } from '../../dist/attendance/scan-processing.service.js';

export async function runCandidateAttendanceChecks({
  database,
  client,
  personId,
  secondPersonId,
  deviceId,
  secondDeviceId,
  credential,
  secondCredential,
  input,
}) {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.DB_INTEGRATION_TEST, 'schema-test');

  const policy = new IdentifierAttendancePolicy(
    new CandidateOperationalAttendancePolicy(() => 'Integration'),
  );

  const entryOnly = new AttendanceScanProcessingService(database, policy);

  let settingsOverrides = 0;

  // TEST ONLY:
  // Read real settings from PostgreSQL, but substitute the
  // operating mode in the transaction result.
  // No persistent settings are changed.
  const entryExitDatabase = {
    transaction(operation) {
      return database.transaction((transaction) =>
        operation({
          async query(sql, values) {
            const result = await transaction.query(sql, values);

            if (/\bFROM\s+public\.settings\b/i.test(sql)) {
              const modes = result.rows.filter((row) => row.key === 'scan_mode');

              assert.equal(modes.length, 1);

              assert.equal(modes[0].value, 'entry_only');

              settingsOverrides += 1;

              return {
                ...result,
                rows: result.rows.map((row) =>
                  row.key === 'scan_mode' ? { ...row, value: 'entry_exit' } : row,
                ),
              };
            }

            return result;
          },
        }),
      );
    },
  };

  const entryExit = new AttendanceScanProcessingService(entryExitDatabase, policy);

  const settings = await client.query(`
    SELECT key, value
    FROM public.settings
    ORDER BY key
  `);

  const configuration = Object.fromEntries(settings.rows.map(({ key, value }) => [key, value]));

  assert.equal(configuration.scan_mode, 'entry_only');

  for (const key of ['duplicate_window_entry_only', 'duplicate_window_entry_exit']) {
    console.log(`CANDIDATE_SETTINGS_KEY_PRESENT=${key}:${Object.hasOwn(configuration, key)}`);

    console.log(`CANDIDATE_SETTINGS_VALUE_TYPE=${key}:${typeof configuration[key]}`);

    assert.ok(Object.hasOwn(configuration, key), `Missing candidate setting: ${key}`);

    assert.equal(typeof configuration[key], 'number');
    assert.ok(Number.isSafeInteger(configuration[key]));
    assert.ok(configuration[key] > 0);
  }

  const entryOnlyWindow = BigInt(configuration.duplicate_window_entry_only) * 1_000_000n;

  const entryExitWindow = BigInt(configuration.duplicate_window_entry_exit) * 1_000_000n;

  function toTimestamp(micros) {
    const milliseconds = micros / 1000n;

    const seconds = new Date(Number(milliseconds)).toISOString().slice(0, 19);

    const fraction = String(micros % 1_000_000n).padStart(6, '0');

    return `${seconds}.${fraction}Z`;
  }

  // Use a deterministic event timeline after all existing
  // synthetic attendance events.
  const latest = await client.query(
    `SELECT
       (
         extract(
           epoch FROM max(
             greatest(entry_at, exit_at)
           )
         ) * 1000000
       )::bigint::text AS micros
     FROM public.visits
     WHERE xie_id IN ($1, $2)`,
    [personId, secondPersonId],
  );

  assert.ok(latest.rows[0].micros);

  const base = BigInt(latest.rows[0].micros) + entryOnlyWindow + entryExitWindow + 1_000_000n;

  function scan(barcode, micros) {
    return {
      scanId: randomUUID(),
      barcode,
      scannedAt: toTimestamp(micros),
    };
  }

  async function state(identifier) {
    const result = await client.query(
      `SELECT
         id::text AS id,
         mode,
         to_char(
           entry_at AT TIME ZONE 'UTC',
           'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
         ) AS entry_at,
         to_char(
           exit_at AT TIME ZONE 'UTC',
           'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
         ) AS exit_at,
         auto_closed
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
       WHERE device_id = $1
         AND scan_id = $2`,
      [id, scanId],
    );

    return result.rows;
  }

  let checks = 0;

  function accepted(message) {
    checks += 1;
    console.log(`CANDIDATE PASS: ${message}`);
  }

  async function processScan(service, request, expected, id = deviceId, token = credential) {
    const result = await service.process(input(request, id, token));

    assert.equal(result.kind, 'processed');
    assert.equal(result.status, 200);
    assert.equal(result.response.outcome, expected);

    assert.equal(result.response.scannedAt, request.scannedAt);

    assert.deepEqual(await persisted(id, request.scanId), [
      {
        http_status: 200,
        response: result.response,
      },
    ]);

    return result;
  }

  // Entry-only mode.
  const initial = await state(personId);

  const first = scan(personId, base);

  const firstResult = await processScan(entryOnly, first, 'WELCOME');

  const afterEntry = await state(personId);

  assert.equal(afterEntry.length, initial.length + 1);
  assert.equal(afterEntry.at(-1).mode, 'entry_only');
  assert.equal(afterEntry.at(-1).exit_at, null);

  accepted('Entry-only mutation and response persisted');

  const duplicate = scan(personId, base + entryOnlyWindow - 1n);

  await processScan(entryOnly, duplicate, 'ALREADY_LOGGED');

  assert.deepEqual(await state(personId), afterEntry);

  accepted('Entry-only suppression one microsecond before boundary');

  const boundary = scan(personId, base + entryOnlyWindow);

  await processScan(entryOnly, boundary, 'WELCOME');

  assert.equal((await state(personId)).length, initial.length + 2);

  accepted('Entry-only exact boundary creates another visit');

  const replay = await entryOnly.process(input(first));

  assert.equal(replay.kind, 'replay');
  assert.deepEqual(replay.response, firstResult.response);

  accepted('Accepted historical scan replays before chronology evaluation');

  const oldScan = scan(personId, base - 1n);

  const beforeOldScan = await state(personId);

  await assert.rejects(
    () => entryOnly.process(input(oldScan)),
    (error) => error instanceof Error && error.message === 'OUT_OF_ORDER_SCAN',
  );

  assert.deepEqual(await state(personId), beforeOldScan);

  assert.deepEqual(await persisted(deviceId, oldScan.scanId), []);

  accepted('Out-of-order scan leaves no permanent request or visit');

  // Entry-exit mode, with test-only settings substitution.
  const secondBase = base + entryOnlyWindow + entryExitWindow;

  const secondInitial = await state(secondPersonId);

  const concurrentA = scan(secondPersonId, secondBase);
  const concurrentB = scan(secondPersonId, secondBase);

  const concurrent = await Promise.all([
    entryExit.process(input(concurrentA)),
    entryExit.process(input(concurrentB, secondDeviceId, secondCredential)),
  ]);

  assert.ok(concurrent.every((result) => result.kind === 'processed'));

  assert.deepEqual(concurrent.map((result) => result.response.outcome).sort(), [
    'ALREADY_LOGGED',
    'WELCOME',
  ]);

  assert.equal((await persisted(deviceId, concurrentA.scanId)).length, 1);

  assert.equal((await persisted(secondDeviceId, concurrentB.scanId)).length, 1);

  const opened = await state(secondPersonId);

  assert.equal(opened.length, secondInitial.length + 1);

  assert.equal(opened.at(-1).mode, 'entry_exit');
  assert.equal(opened.at(-1).exit_at, null);

  accepted('Cross-device candidate concurrency creates one open visit');

  const earlyExit = scan(secondPersonId, secondBase + entryExitWindow - 1n);

  await processScan(entryExit, earlyExit, 'ALREADY_LOGGED');

  assert.deepEqual(await state(secondPersonId), opened);

  accepted('Early exit is suppressed without changing open visit');

  const exitScan = scan(secondPersonId, secondBase + entryExitWindow);

  await processScan(entryExit, exitScan, 'GOODBYE', secondDeviceId, secondCredential);

  const closed = await state(secondPersonId);

  assert.equal(closed.length, opened.length);

  assert.equal(closed.at(-1).exit_at, exitScan.scannedAt);

  assert.equal(closed.at(-1).auto_closed, false);

  accepted('Exact candidate exit boundary closes the original visit');

  const afterExitDuplicate = scan(secondPersonId, secondBase + entryExitWindow * 2n - 1n);

  await processScan(entryExit, afterExitDuplicate, 'ALREADY_LOGGED');

  assert.deepEqual(await state(secondPersonId), closed);

  accepted('Duplicate suppression uses the committed exit timestamp');

  const reentry = scan(secondPersonId, secondBase + entryExitWindow * 2n);

  await processScan(entryExit, reentry, 'WELCOME');

  const reopened = await state(secondPersonId);

  assert.equal(reopened.length, closed.length + 1);
  assert.equal(reopened.at(-1).exit_at, null);

  accepted('Candidate permits re-entry at exact boundary');

  const transition = scan(secondPersonId, secondBase + entryExitWindow * 3n);

  await assert.rejects(
    () => entryOnly.process(input(transition)),
    (error) => error instanceof Error && error.message === 'ATTENDANCE_MODE_TRANSITION_REQUIRED',
  );

  assert.deepEqual(await state(secondPersonId), reopened);

  assert.deepEqual(await persisted(deviceId, transition.scanId), []);

  accepted('Unresolved mode transition leaves attendance unchanged');

  assert.ok(settingsOverrides > 0);

  const finalSettings = await client.query(`
    SELECT key, value
    FROM public.settings
    ORDER BY key
  `);

  assert.deepEqual(finalSettings.rows, settings.rows);

  accepted('Persistent database settings remain unchanged');

  assert.equal(checks, 12);

  console.log('12 LIVE CANDIDATE ATTENDANCE CHECKS PASSED');
}
