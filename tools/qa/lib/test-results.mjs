import { posix, win32 } from 'node:path';

export const NORMALIZED_STATUSES = Object.freeze([
  'passed',
  'failed',
  'pending',
  'skipped',
  'todo',
  'disabled',
  'cancelled',
  'unknown',
]);

export function normalizeVitestStatus(status) {
  switch (status) {
    case 'passed':
    case 'failed':
    case 'pending':
    case 'skipped':
    case 'todo':
    case 'disabled':
      return status;
    default:
      return 'unknown';
  }
}

export function normalizeRepositoryPath(filePath, repositoryRoot) {
  if (typeof filePath !== 'string' || !filePath.trim() || filePath.includes('\0')) {
    throw new Error('Test file path must be a non-empty valid string');
  }

  if (
    typeof repositoryRoot !== 'string' ||
    !repositoryRoot.trim() ||
    repositoryRoot.includes('\0')
  ) {
    throw new Error('Repository root must be a non-empty valid string');
  }

  const isWindowsPath = (value) =>
    /^[a-zA-Z]:[\\/]/.test(value) || /^[\\/]{2}[^\\/]+[\\/][^\\/]+(?:[\\/]|$)/.test(value);

  const windows = isWindowsPath(repositoryRoot);
  const path = windows ? win32 : posix;

  if (!path.isAbsolute(repositoryRoot) || !path.isAbsolute(filePath)) {
    throw new Error('Repository root and test file must use absolute paths');
  }

  if (windows !== isWindowsPath(filePath)) {
    throw new Error('Repository root and test file must use compatible path formats');
  }

  const root = path.normalize(repositoryRoot);
  const file = path.normalize(filePath);
  const relative = path.relative(root, file);

  if (
    !relative ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error('Test file must be inside the repository');
  }

  return windows ? relative.replaceAll('\\', '/') : relative;
}

export function createTestIdentity({ runner, file, suite, name, occurrence = 0 }) {
  if (typeof runner !== 'string' || !runner.trim()) {
    throw new Error('Test runner must be specified');
  }

  if (typeof file !== 'string' || !file.trim()) {
    throw new Error('Test file must be specified');
  }

  if (!Array.isArray(suite) || !suite.every((title) => typeof title === 'string')) {
    throw new Error('Test suite must be an array of strings');
  }

  if (typeof name !== 'string') {
    throw new Error('Test name must be a string');
  }

  if (!Number.isSafeInteger(occurrence) || occurrence < 0) {
    throw new Error('Test occurrence must be a non-negative safe integer');
  }

  return JSON.stringify([runner, file, suite, name, occurrence]);
}

export function normalizeVitestAssertion(assertion, file, occurrence = 0) {
  if (!assertion || typeof assertion !== 'object' || Array.isArray(assertion)) {
    throw new Error('Invalid Vitest assertion record');
  }

  if (typeof assertion.status !== 'string') {
    throw new Error('Invalid Vitest assertion status');
  }

  if (typeof assertion.fullName !== 'string') {
    throw new Error('Invalid Vitest assertion full name');
  }

  const runner = 'vitest';
  const suite = assertion.ancestorTitles;
  const name = assertion.title;

  const identity = createTestIdentity({
    runner,
    file,
    suite,
    name,
    occurrence,
  });

  const status = normalizeVitestStatus(assertion.status);
  const durationMs = assertion.duration ?? null;
  const failureMessages = assertion.failureMessages;

  if (
    durationMs !== null &&
    (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0)
  ) {
    throw new Error('Invalid Vitest assertion duration');
  }

  if (
    failureMessages !== null &&
    (!Array.isArray(failureMessages) ||
      !failureMessages.every((message) => typeof message === 'string'))
  ) {
    throw new Error('Invalid Vitest assertion failure messages');
  }

  return {
    identity,
    runner,
    file,
    suite: [...suite],
    name,
    fullName: assertion.fullName,
    occurrence,
    status,
    rawStatus: assertion.status,
    durationMs,
    failureMessages: failureMessages === null ? null : [...failureMessages],
  };
}

export function normalizeVitestFileResult(result, repositoryRoot) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error('Invalid Vitest file result');
  }

  if (result.status !== 'passed' && result.status !== 'failed') {
    throw new Error('Invalid Vitest file result status');
  }

  if (typeof result.message !== 'string') {
    throw new Error('Invalid Vitest file result message');
  }

  if (!Array.isArray(result.assertionResults)) {
    throw new Error('Invalid Vitest assertion results collection');
  }

  const file = normalizeRepositoryPath(result.name, repositoryRoot);

  const occurrences = new Map();

  const tests = result.assertionResults.map((assertion) => {
    const suite = assertion?.ancestorTitles;
    const name = assertion?.title;

    const baseIdentity = createTestIdentity({
      runner: 'vitest',
      file,
      suite,
      name,
    });

    const occurrence = occurrences.get(baseIdentity) ?? 0;

    occurrences.set(baseIdentity, occurrence + 1);

    return normalizeVitestAssertion(assertion, file, occurrence);
  });

  const hasFailedTests = tests.some((test) => test.status === 'failed');

  return {
    file,
    status: result.status,
    message: result.message,
    testCount: tests.length,
    hasFailedTests,
    hasFileFailure: result.status === 'failed',
    statusConsistent: result.status !== 'passed' || !hasFailedTests,
    tests,
  };
}

export function countTestOutcomes(tests) {
  if (!Array.isArray(tests)) {
    throw new Error('Test records must be an array');
  }

  const counts = Object.fromEntries(NORMALIZED_STATUSES.map((status) => [status, 0]));

  for (const test of tests) {
    if (!test || !NORMALIZED_STATUSES.includes(test.status)) {
      throw new Error('Invalid normalized test status');
    }

    counts[test.status] += 1;
  }

  return {
    total: tests.length,
    ...counts,
  };
}

export function extractVitestAggregates(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    throw new Error('Invalid Vitest JSON report');
  }

  const fields = [
    'numTotalTests',
    'numPassedTests',
    'numFailedTests',
    'numPendingTests',
    'numTodoTests',
    'numTotalTestSuites',
    'numPassedTestSuites',
    'numFailedTestSuites',
    'numPendingTestSuites',
  ];

  const aggregates = {};

  for (const field of fields) {
    const value = report[field];

    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`Invalid Vitest aggregate: ${field}`);
    }

    aggregates[field] = value;
  }

  if (typeof report.success !== 'boolean') {
    throw new Error('Invalid Vitest report success flag');
  }

  return {
    ...aggregates,
    success: report.success,
  };
}

export function reconcileVitestAggregates(aggregates, files, counts) {
  const checks = {
    totalTestsMatch: aggregates.numTotalTests === counts.total,

    passedTestsMatch: aggregates.numPassedTests === counts.passed,

    failedTestsMatch: aggregates.numFailedTests === counts.failed,

    pendingTestsMatch: aggregates.numPendingTests === counts.pending + counts.skipped,

    todoTestsMatch: aggregates.numTodoTests === counts.todo,

    testTotalsConsistent:
      aggregates.numTotalTests ===
      aggregates.numPassedTests +
        aggregates.numFailedTests +
        aggregates.numPendingTests +
        aggregates.numTodoTests,

    suiteTotalsConsistent:
      aggregates.numTotalTestSuites ===
      aggregates.numPassedTestSuites +
        aggregates.numFailedTestSuites +
        aggregates.numPendingTestSuites,

    fileStatusesConsistent: files.every((file) => file.statusConsistent),

    recognizedOutcomesOnly: counts.unknown === 0 && counts.disabled === 0 && counts.cancelled === 0,

    successFlagConsistent:
      !aggregates.success ||
      (aggregates.numFailedTests === 0 &&
        aggregates.numFailedTestSuites === 0 &&
        files.every((file) => !file.hasFileFailure)),
  };

  const failedChecks = Object.entries(checks)
    .filter(([, passed]) => !passed)
    .map(([name]) => name);

  return {
    checks,
    failedChecks,
    passed: failedChecks.length === 0,
  };
}

export function normalizeVitestReport(report, repositoryRoot) {
  const aggregates = extractVitestAggregates(report);

  if (!Array.isArray(report.testResults)) {
    throw new Error('Invalid Vitest test results collection');
  }

  const files = report.testResults.map((result) =>
    normalizeVitestFileResult(result, repositoryRoot),
  );

  const tests = files.flatMap((file) => file.tests);
  const counts = countTestOutcomes(tests);

  const reconciliation = reconcileVitestAggregates(aggregates, files, counts);

  const checks = {
    reportConsistent: reconciliation.passed,
    reporterSuccessful: aggregates.success,
    nonEmptyReport: files.length > 0,
    testsPresent: counts.total > 0,
    allTestsPassed: counts.total > 0 && counts.passed === counts.total,
    noFailedSuites: aggregates.numFailedTestSuites === 0,
    noPendingSuites: aggregates.numPendingTestSuites === 0,
    noFileFailures: files.every((file) => !file.hasFileFailure),
    noFileErrors: files.every((file) => file.message === ''),
    noAssertionErrors: tests.every(
      (test) => test.failureMessages === null || test.failureMessages.length === 0,
    ),
  };

  const failedChecks = Object.entries(checks)
    .filter(([, passed]) => !passed)
    .map(([name]) => name);

  return {
    runner: 'vitest',
    aggregates,
    files,
    tests,
    counts,
    reconciliation,
    reportAcceptance: {
      checks,
      failedChecks,
      passed: failedChecks.length === 0,
    },
  };
}
