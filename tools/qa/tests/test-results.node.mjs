import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  NORMALIZED_STATUSES,
  normalizeVitestStatus,
  normalizeRepositoryPath,
  createTestIdentity,
  normalizeVitestAssertion,
  normalizeVitestFileResult,
  countTestOutcomes,
  extractVitestAggregates,
  reconcileVitestAggregates,
  normalizeVitestReport,
} from '../lib/test-results.mjs';

const ROOT = '/repository';
const FILE = '/repository/tests/example.test.ts';

function createAssertion(overrides = {}) {
  return {
    ancestorTitles: ['Example suite'],
    fullName: 'Example suite example test',
    title: 'example test',
    status: 'passed',
    duration: 10,
    failureMessages: [],
    ...overrides,
  };
}

function createFileResult(overrides = {}) {
  return {
    name: FILE,
    status: 'passed',
    message: '',
    assertionResults: [createAssertion()],
    ...overrides,
  };
}

function createReport(overrides = {}) {
  return {
    numTotalTests: 1,
    numPassedTests: 1,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    numTotalTestSuites: 1,
    numPassedTestSuites: 1,
    numFailedTestSuites: 0,
    numPendingTestSuites: 0,
    success: true,
    testResults: [createFileResult()],
    ...overrides,
  };
}

test('T01: preserves recognized Vitest statuses', () => {
  for (const status of ['passed', 'failed', 'pending', 'skipped', 'todo', 'disabled']) {
    assert.equal(normalizeVitestStatus(status), status);
  }
});

test('T02: maps unrecognized Vitest statuses to unknown', () => {
  for (const status of ['invalid', 'cancelled', '', null, undefined, 123]) {
    assert.equal(normalizeVitestStatus(status), 'unknown');
  }
});

test('T03: canonical status vocabulary is immutable', () => {
  assert.equal(Object.isFrozen(NORMALIZED_STATUSES), true);
  assert.equal(new Set(NORMALIZED_STATUSES).size, NORMALIZED_STATUSES.length);
});

test('T04: normalizes Linux repository paths', () => {
  assert.equal(normalizeRepositoryPath(FILE, ROOT), 'tests/example.test.ts');
});

test('T05: normalizes Windows repository paths', () => {
  assert.equal(
    normalizeRepositoryPath('C:\\repository\\tests\\example.test.ts', 'C:\\repository'),
    'tests/example.test.ts',
  );
});

test('T06: normalizes Windows forward-slash paths', () => {
  assert.equal(
    normalizeRepositoryPath('C:/repository/tests/example.test.ts', 'C:/repository'),
    'tests/example.test.ts',
  );
});

test('T07: rejects paths outside the repository', () => {
  assert.throws(() => normalizeRepositoryPath('/outside/example.test.ts', ROOT));
});

test('T08: rejects repository prefix collisions', () => {
  assert.throws(() => normalizeRepositoryPath('/repository-other/example.test.ts', ROOT));
});

test('T09: rejects traversal outside the repository', () => {
  assert.throws(() => normalizeRepositoryPath('/repository/../outside/example.test.ts', ROOT));
});

test('T10: rejects Windows cross-drive paths', () => {
  assert.throws(() => normalizeRepositoryPath('D:\\tests\\example.test.ts', 'C:\\repository'));
});

test('T11: rejects relative file paths', () => {
  assert.throws(() => normalizeRepositoryPath('tests/example.test.ts', ROOT));
});

test('T12: rejects relative repository roots', () => {
  assert.throws(() => normalizeRepositoryPath(FILE, 'repository'));
});

test('T13: rejects the repository root as a test file', () => {
  assert.throws(() => normalizeRepositoryPath(ROOT, ROOT));
});

test('T14: rejects null characters in paths', () => {
  assert.throws(() => normalizeRepositoryPath('/repository/tests/\0example.test.ts', ROOT));
});

test('T15: produces deterministic test identities', () => {
  const input = {
    runner: 'vitest',
    file: 'tests/example.test.ts',
    suite: ['Outer', 'Inner'],
    name: 'example test',
  };

  assert.equal(createTestIdentity(input), createTestIdentity(input));

  assert.deepEqual(JSON.parse(createTestIdentity(input)), [
    input.runner,
    input.file,
    input.suite,
    input.name,
    0,
  ]);
});

test('T16: prevents delimiter-based identity collisions', () => {
  const common = {
    runner: 'vitest',
    file: 'tests/example.test.ts',
  };

  assert.notEqual(
    createTestIdentity({
      ...common,
      suite: ['A', 'B'],
      name: 'C',
    }),
    createTestIdentity({
      ...common,
      suite: ['A'],
      name: 'B C',
    }),
  );
});

test('T17: preserves Unicode and whitespace in identities', () => {
  const input = {
    runner: 'vitest',
    file: 'tests/example.test.ts',
    suite: [' Unicode \u00a0'],
    name: ' परीक्षण \u200b ',
  };

  assert.deepEqual(JSON.parse(createTestIdentity(input)), [
    input.runner,
    input.file,
    input.suite,
    input.name,
    0,
  ]);
});

test('T18: rejects malformed suite hierarchies', () => {
  assert.throws(() =>
    createTestIdentity({
      runner: 'vitest',
      file: 'tests/example.test.ts',
      suite: ['valid', 123],
      name: 'example test',
    }),
  );
});

test('T19: normalizes a valid assertion', () => {
  const result = normalizeVitestAssertion(createAssertion(), 'tests/example.test.ts');

  assert.equal(result.runner, 'vitest');
  assert.equal(result.file, 'tests/example.test.ts');
  assert.equal(result.name, 'example test');
  assert.equal(result.occurrence, 0);
  assert.equal(result.status, 'passed');
  assert.equal(result.rawStatus, 'passed');
  assert.equal(result.durationMs, 10);
  assert.deepEqual(result.suite, ['Example suite']);
  assert.deepEqual(result.failureMessages, []);
});

test('T20: preserves unavailable assertion duration', () => {
  for (const duration of [undefined, null]) {
    const result = normalizeVitestAssertion(createAssertion({ duration }), 'tests/example.test.ts');

    assert.equal(result.durationMs, null);
  }
});

test('T21: preserves zero assertion duration', () => {
  const result = normalizeVitestAssertion(
    createAssertion({ duration: 0 }),
    'tests/example.test.ts',
  );

  assert.equal(result.durationMs, 0);
});

test('T22: rejects invalid assertion durations', () => {
  for (const duration of [-1, NaN, Infinity, '10', true]) {
    assert.throws(() =>
      normalizeVitestAssertion(createAssertion({ duration }), 'tests/example.test.ts'),
    );
  }
});

test('T23: preserves assertion failure diagnostics', () => {
  const result = normalizeVitestAssertion(
    createAssertion({
      status: 'failed',
      failureMessages: ['Expected true but received false'],
    }),
    'tests/example.test.ts',
  );

  assert.equal(result.status, 'failed');
  assert.deepEqual(result.failureMessages, ['Expected true but received false']);
});

test('T24: preserves nullable failure diagnostics', () => {
  const result = normalizeVitestAssertion(
    createAssertion({ failureMessages: null }),
    'tests/example.test.ts',
  );

  assert.equal(result.failureMessages, null);
});

test('T25: rejects malformed failure diagnostics', () => {
  for (const failureMessages of [undefined, 'error', [123], {}]) {
    assert.throws(() =>
      normalizeVitestAssertion(createAssertion({ failureMessages }), 'tests/example.test.ts'),
    );
  }
});

test('T26: preserves unknown raw assertion statuses', () => {
  const result = normalizeVitestAssertion(
    createAssertion({ status: 'unexpected-status' }),
    'tests/example.test.ts',
  );

  assert.equal(result.status, 'unknown');
  assert.equal(result.rawStatus, 'unexpected-status');
});

test('T27: rejects malformed assertion records', () => {
  for (const assertion of [null, undefined, [], 'invalid', 123]) {
    assert.throws(() => normalizeVitestAssertion(assertion, 'tests/example.test.ts'));
  }
});

test('T28: rejects invalid assertion status types', () => {
  for (const status of [null, undefined, 123, true]) {
    assert.throws(() =>
      normalizeVitestAssertion(createAssertion({ status }), 'tests/example.test.ts'),
    );
  }
});

test('T29: normalizes a valid file result', () => {
  const result = normalizeVitestFileResult(createFileResult(), ROOT);

  assert.equal(result.file, 'tests/example.test.ts');
  assert.equal(result.status, 'passed');
  assert.equal(result.testCount, 1);
  assert.equal(result.hasFailedTests, false);
  assert.equal(result.hasFileFailure, false);
  assert.equal(result.statusConsistent, true);
});

test('T30: detects file failures without failed assertions', () => {
  const result = normalizeVitestFileResult(
    createFileResult({
      status: 'failed',
      message: 'Worker initialization failed',
      assertionResults: [],
    }),
    ROOT,
  );

  assert.equal(result.hasFileFailure, true);
  assert.equal(result.hasFailedTests, false);
  assert.equal(result.testCount, 0);
  assert.equal(result.message, 'Worker initialization failed');
});

test('T31: detects contradictory file and assertion statuses', () => {
  const result = normalizeVitestFileResult(
    createFileResult({
      status: 'passed',
      assertionResults: [createAssertion({ status: 'failed' })],
    }),
    ROOT,
  );

  assert.equal(result.hasFailedTests, true);
  assert.equal(result.statusConsistent, false);
});

test('T32: assigns distinct identities to repeated test executions', () => {
  const result = normalizeVitestFileResult(
    createFileResult({
      assertionResults: [createAssertion(), createAssertion()],
    }),
    ROOT,
  );

  assert.equal(result.testCount, 2);
  assert.equal(result.tests.length, 2);
  assert.notEqual(result.tests[0].identity, result.tests[1].identity);

  assert.deepEqual(
    result.tests.map((item) => item.occurrence),
    [0, 1],
  );
});

test('T33: preserves empty assertion collections', () => {
  const result = normalizeVitestFileResult(createFileResult({ assertionResults: [] }), ROOT);

  assert.equal(result.testCount, 0);
  assert.deepEqual(result.tests, []);
});

test('T34: rejects invalid file result statuses', () => {
  for (const status of ['pending', 'unknown', null, undefined]) {
    assert.throws(() => normalizeVitestFileResult(createFileResult({ status }), ROOT));
  }
});

test('T35: rejects malformed assertion collections', () => {
  for (const assertionResults of [null, undefined, {}, 'invalid']) {
    assert.throws(() => normalizeVitestFileResult(createFileResult({ assertionResults }), ROOT));
  }
});

test('T36: rejects file results outside the repository', () => {
  assert.throws(() =>
    normalizeVitestFileResult(createFileResult({ name: '/outside/example.test.ts' }), ROOT),
  );
});

test('T37: independently counts all normalized outcomes', () => {
  const tests = NORMALIZED_STATUSES.map((status) => ({ status }));

  const counts = countTestOutcomes(tests);

  assert.equal(counts.total, NORMALIZED_STATUSES.length);

  for (const status of NORMALIZED_STATUSES) {
    assert.equal(counts[status], 1);
  }
});

test('T38: preserves duplicate records in outcome counts', () => {
  const record = { status: 'passed' };

  const counts = countTestOutcomes([record, record, record]);

  assert.equal(counts.total, 3);
  assert.equal(counts.passed, 3);
});

test('T39: counts empty test collections correctly', () => {
  const counts = countTestOutcomes([]);

  assert.equal(counts.total, 0);

  for (const status of NORMALIZED_STATUSES) {
    assert.equal(counts[status], 0);
  }
});

test('T40: rejects invalid normalized outcome records', () => {
  for (const tests of [null, {}, [null], [{}], [{ status: 'invalid' }]]) {
    assert.throws(() => countTestOutcomes(tests));
  }
});

test('T41: extracts valid reported aggregates', () => {
  const aggregates = extractVitestAggregates(createReport());

  assert.equal(aggregates.numTotalTests, 1);
  assert.equal(aggregates.numPassedTests, 1);
  assert.equal(aggregates.numFailedTests, 0);
  assert.equal(aggregates.success, true);
});

test('T42: rejects missing mandatory aggregate fields', () => {
  const fields = Object.keys(extractVitestAggregates(createReport()));

  for (const field of fields) {
    const report = createReport();

    delete report[field];

    assert.throws(() => extractVitestAggregates(report));
  }
});

test('T43: rejects invalid aggregate counts', () => {
  for (const value of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '1', null, true]) {
    assert.throws(() => extractVitestAggregates(createReport({ numTotalTests: value })));
  }
});

test('T44: rejects invalid reporter success flags', () => {
  for (const success of ['true', 1, null, undefined]) {
    assert.throws(() => extractVitestAggregates(createReport({ success })));
  }
});

test('T45: rejects malformed report objects', () => {
  for (const report of [null, undefined, [], 'invalid', 123]) {
    assert.throws(() => extractVitestAggregates(report));
  }
});

function reconcileReport(report) {
  const aggregates = extractVitestAggregates(report);

  const files = report.testResults.map((result) => normalizeVitestFileResult(result, ROOT));

  const counts = countTestOutcomes(files.flatMap((file) => file.tests));

  return reconcileVitestAggregates(aggregates, files, counts);
}

test('T46: reconciles a consistent successful report', () => {
  const result = reconcileReport(createReport());

  assert.equal(result.passed, true);
  assert.deepEqual(result.failedChecks, []);
});

test('T47: detects incorrect total test counts', () => {
  const result = reconcileReport(createReport({ numTotalTests: 2 }));

  assert.equal(result.passed, false);
  assert.ok(result.failedChecks.includes('totalTestsMatch'));
});

test('T48: detects incorrect passed test counts', () => {
  const result = reconcileReport(createReport({ numPassedTests: 0 }));

  assert.equal(result.passed, false);
  assert.ok(result.failedChecks.includes('passedTestsMatch'));
});

test('T49: detects incorrect failed test counts', () => {
  const result = reconcileReport(createReport({ numFailedTests: 1 }));

  assert.equal(result.passed, false);
  assert.ok(result.failedChecks.includes('failedTestsMatch'));
});

test('T50: combines pending and skipped reporter counts', () => {
  const result = reconcileReport(
    createReport({
      numTotalTests: 2,
      numPassedTests: 0,
      numPendingTests: 2,
      testResults: [
        createFileResult({
          assertionResults: [
            createAssertion({ status: 'pending' }),
            createAssertion({ status: 'skipped' }),
          ],
        }),
      ],
    }),
  );

  assert.equal(result.checks.pendingTestsMatch, true);
  assert.equal(result.passed, true);
});

test('T51: detects incorrect pending test counts', () => {
  const result = reconcileReport(createReport({ numPendingTests: 1 }));

  assert.equal(result.passed, false);
  assert.ok(result.failedChecks.includes('pendingTestsMatch'));
});

test('T52: reconciles TODO test counts', () => {
  const result = reconcileReport(
    createReport({
      numPassedTests: 0,
      numTodoTests: 1,
      testResults: [
        createFileResult({
          assertionResults: [createAssertion({ status: 'todo' })],
        }),
      ],
    }),
  );

  assert.equal(result.checks.todoTestsMatch, true);
  assert.equal(result.passed, true);
});

test('T53: detects incorrect TODO test counts', () => {
  const result = reconcileReport(createReport({ numTodoTests: 1 }));

  assert.equal(result.passed, false);
  assert.ok(result.failedChecks.includes('todoTestsMatch'));
});

test('T54: detects inconsistent suite aggregate totals', () => {
  const result = reconcileReport(createReport({ numTotalTestSuites: 2 }));

  assert.equal(result.passed, false);
  assert.ok(result.failedChecks.includes('suiteTotalsConsistent'));
});

test('T55: does not equate suite totals with file counts', () => {
  const result = reconcileReport(
    createReport({
      numTotalTestSuites: 3,
      numPassedTestSuites: 3,
    }),
  );

  assert.equal(result.passed, true);
});

test('T56: detects contradictory reporter success flags', () => {
  const result = reconcileReport(
    createReport({
      numPassedTests: 0,
      numFailedTests: 1,
      numPassedTestSuites: 0,
      numFailedTestSuites: 1,
      success: true,
      testResults: [
        createFileResult({
          status: 'failed',
          assertionResults: [createAssertion({ status: 'failed' })],
        }),
      ],
    }),
  );

  assert.equal(result.passed, false);
  assert.ok(result.failedChecks.includes('successFlagConsistent'));
});

test('T57: accepts a consistent fully passed report', () => {
  const result = normalizeVitestReport(createReport(), ROOT);

  assert.equal(result.runner, 'vitest');
  assert.equal(result.counts.total, 1);
  assert.equal(result.counts.passed, 1);
  assert.equal(result.reconciliation.passed, true);
  assert.equal(result.reportAcceptance.passed, true);
  assert.deepEqual(result.reportAcceptance.failedChecks, []);
});

test('T58: rejects an empty successful report', () => {
  const result = normalizeVitestReport(
    createReport({
      numTotalTests: 0,
      numPassedTests: 0,
      numTotalTestSuites: 0,
      numPassedTestSuites: 0,
      testResults: [],
    }),
    ROOT,
  );

  assert.equal(result.reportAcceptance.passed, false);
  assert.ok(result.reportAcceptance.failedChecks.includes('nonEmptyReport'));
  assert.ok(result.reportAcceptance.failedChecks.includes('testsPresent'));
});

test('T59: rejects a report containing no individual tests', () => {
  const result = normalizeVitestReport(
    createReport({
      numTotalTests: 0,
      numPassedTests: 0,
      testResults: [createFileResult({ assertionResults: [] })],
    }),
    ROOT,
  );

  assert.equal(result.reportAcceptance.passed, false);
  assert.ok(result.reportAcceptance.failedChecks.includes('testsPresent'));
});

test('T60: rejects an unsuccessful reporter verdict', () => {
  const result = normalizeVitestReport(createReport({ success: false }), ROOT);

  assert.equal(result.reportAcceptance.passed, false);
  assert.ok(result.reportAcceptance.failedChecks.includes('reporterSuccessful'));
});

test('T61: rejects internally consistent failed tests', () => {
  const result = normalizeVitestReport(
    createReport({
      numPassedTests: 0,
      numFailedTests: 1,
      numPassedTestSuites: 0,
      numFailedTestSuites: 1,
      success: false,
      testResults: [
        createFileResult({
          status: 'failed',
          assertionResults: [
            createAssertion({
              status: 'failed',
              failureMessages: ['Assertion failed'],
            }),
          ],
        }),
      ],
    }),
    ROOT,
  );

  assert.equal(result.reconciliation.passed, true);
  assert.equal(result.reportAcceptance.passed, false);
  assert.ok(result.reportAcceptance.failedChecks.includes('allTestsPassed'));
});

test('T62: rejects skipped and pending tests', () => {
  for (const status of ['skipped', 'pending']) {
    const result = normalizeVitestReport(
      createReport({
        numPassedTests: 0,
        numPendingTests: 1,
        testResults: [
          createFileResult({
            assertionResults: [createAssertion({ status })],
          }),
        ],
      }),
      ROOT,
    );

    assert.equal(result.reconciliation.passed, true);
    assert.equal(result.reportAcceptance.passed, false);
  }
});

test('T63: rejects TODO tests', () => {
  const result = normalizeVitestReport(
    createReport({
      numPassedTests: 0,
      numTodoTests: 1,
      testResults: [
        createFileResult({
          assertionResults: [createAssertion({ status: 'todo' })],
        }),
      ],
    }),
    ROOT,
  );

  assert.equal(result.reconciliation.passed, true);
  assert.equal(result.reportAcceptance.passed, false);
});

test('T64: rejects unsupported and unknown outcomes', () => {
  for (const status of ['disabled', 'cancelled', 'unexpected']) {
    const result = normalizeVitestReport(
      createReport({
        numPassedTests: 0,
        testResults: [
          createFileResult({
            assertionResults: [createAssertion({ status })],
          }),
        ],
      }),
      ROOT,
    );

    assert.equal(result.reconciliation.passed, false);
    assert.equal(result.reportAcceptance.passed, false);
    assert.ok(result.reconciliation.failedChecks.includes('recognizedOutcomesOnly'));
  }
});

test('T65: rejects file-level failures despite passed assertions', () => {
  const result = normalizeVitestReport(
    createReport({
      numPassedTestSuites: 0,
      numFailedTestSuites: 1,
      success: false,
      testResults: [
        createFileResult({
          status: 'failed',
          message: 'Suite teardown failed',
        }),
      ],
    }),
    ROOT,
  );

  assert.equal(result.counts.passed, 1);
  assert.equal(result.reportAcceptance.passed, false);
  assert.ok(result.reportAcceptance.failedChecks.includes('noFileFailures'));
});

test('T66: rejects pending suites despite passed assertions', () => {
  const result = normalizeVitestReport(
    createReport({
      numPassedTestSuites: 0,
      numPendingTestSuites: 1,
    }),
    ROOT,
  );

  assert.equal(result.reportAcceptance.passed, false);
  assert.ok(result.reportAcceptance.failedChecks.includes('noPendingSuites'));
});

test('T67: rejects file diagnostics despite passed status', () => {
  const result = normalizeVitestReport(
    createReport({
      testResults: [createFileResult({ message: 'Unexpected runtime error' })],
    }),
    ROOT,
  );

  assert.equal(result.reportAcceptance.passed, false);
  assert.ok(result.reportAcceptance.failedChecks.includes('noFileErrors'));
});

test('T68: rejects assertion diagnostics despite passed status', () => {
  const result = normalizeVitestReport(
    createReport({
      testResults: [
        createFileResult({
          assertionResults: [
            createAssertion({
              failureMessages: ['Unexpected assertion error'],
            }),
          ],
        }),
      ],
    }),
    ROOT,
  );

  assert.equal(result.reportAcceptance.passed, false);
  assert.ok(result.reportAcceptance.failedChecks.includes('noAssertionErrors'));
});

test('T69: preserves occurrence-aware identities in complete reports', () => {
  const result = normalizeVitestReport(
    createReport({
      numTotalTests: 2,
      numPassedTests: 2,
      testResults: [
        createFileResult({
          assertionResults: [createAssertion(), createAssertion()],
        }),
      ],
    }),
    ROOT,
  );

  assert.equal(result.tests.length, 2);
  assert.equal(result.counts.passed, 2);
  assert.notEqual(result.tests[0].identity, result.tests[1].identity);

  assert.deepEqual(
    result.tests.map((item) => item.occurrence),
    [0, 1],
  );

  assert.equal(result.reportAcceptance.passed, true);
});

test('T70: rejects inconsistent reported aggregates', () => {
  const result = normalizeVitestReport(createReport({ numTotalTests: 10 }), ROOT);

  assert.equal(result.reconciliation.passed, false);
  assert.equal(result.reportAcceptance.passed, false);
  assert.ok(result.reportAcceptance.failedChecks.includes('reportConsistent'));
});

test('T71: rejects malformed file result collections', () => {
  for (const testResults of [null, undefined, {}, 'invalid']) {
    assert.throws(() => normalizeVitestReport(createReport({ testResults }), ROOT));
  }
});

test('T72: normalizes reports from Windows repository roots', () => {
  const result = normalizeVitestReport(
    createReport({
      testResults: [
        createFileResult({
          name: 'C:\\repository\\tests\\example.test.ts',
        }),
      ],
    }),
    'C:\\repository',
  );

  assert.equal(result.tests[0].file, 'tests/example.test.ts');
  assert.equal(result.reportAcceptance.passed, true);
});

test('T73: normalizes forward-slash UNC paths', () => {
  assert.equal(
    normalizeRepositoryPath('//server/share/repository/tests/a.ts', '//server/share/repository'),
    'tests/a.ts',
  );
});

test('T74: normalizes backslash UNC paths', () => {
  assert.equal(
    normalizeRepositoryPath(
      '\\\\server\\share\\repository\\tests\\a.ts',
      '\\\\server\\share\\repository',
    ),
    'tests/a.ts',
  );
});

test('T75: handles case-insensitive UNC paths', () => {
  assert.equal(
    normalizeRepositoryPath('//SERVER/SHARE/repository/tests/a.ts', '//server/share/repository'),
    'tests/a.ts',
  );
});

test('T76: rejects different UNC network shares', () => {
  assert.throws(() =>
    normalizeRepositoryPath('//server/other/repository/tests/a.ts', '//server/share/repository'),
  );
});

test('T77: rejects UNC repository prefix collisions', () => {
  assert.throws(() =>
    normalizeRepositoryPath(
      '//server/share/repository-other/tests/a.ts',
      '//server/share/repository',
    ),
  );
});

test('T78: rejects UNC traversal outside the repository', () => {
  assert.throws(() =>
    normalizeRepositoryPath(
      '//server/share/repository/../outside/a.ts',
      '//server/share/repository',
    ),
  );
});

test('T79: rejects incompatible Windows and POSIX paths', () => {
  assert.throws(() => normalizeRepositoryPath('/repository/tests/a.ts', 'C:/repository'));

  assert.throws(() => normalizeRepositoryPath('C:/repository/tests/a.ts', '/repository'));
});

test('T80: handles Windows repository root case variation', () => {
  assert.equal(normalizeRepositoryPath('C:/REPOSITORY/tests/a.ts', 'c:/repository'), 'tests/a.ts');
});

test('T81: assigns distinct occurrence-aware identities', () => {
  const result = normalizeVitestFileResult(
    createFileResult({
      assertionResults: [createAssertion(), createAssertion(), createAssertion()],
    }),
    ROOT,
  );

  assert.deepEqual(
    result.tests.map((item) => item.occurrence),
    [0, 1, 2],
  );

  assert.equal(new Set(result.tests.map((item) => item.identity)).size, 3);
});

test('T82: starts occurrence numbering independently for different titles', () => {
  const result = normalizeVitestFileResult(
    createFileResult({
      assertionResults: [
        createAssertion(),
        createAssertion({ title: 'another test' }),
        createAssertion(),
      ],
    }),
    ROOT,
  );

  assert.deepEqual(
    result.tests.map((item) => item.occurrence),
    [0, 0, 1],
  );
});

test('T83: rejects invalid occurrence values', () => {
  for (const occurrence of [-1, 1.5, NaN, Infinity, '1']) {
    assert.throws(() =>
      createTestIdentity({
        runner: 'vitest',
        file: 'tests/example.test.ts',
        suite: [],
        name: 'example',
        occurrence,
      }),
    );
  }
});

test('T84: preserves occurrence-aware parameterized test records', () => {
  const result = normalizeVitestReport(
    createReport({
      numTotalTests: 5,
      numPassedTests: 5,
      testResults: [
        createFileResult({
          assertionResults: Array.from({ length: 5 }, () =>
            createAssertion({
              title: 'rejects invalid error messages',
            }),
          ),
        }),
      ],
    }),
    ROOT,
  );

  assert.equal(result.tests.length, 5);
  assert.equal(new Set(result.tests.map((item) => item.identity)).size, 5);
  assert.equal(result.reportAcceptance.passed, true);
});
