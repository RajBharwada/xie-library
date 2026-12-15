import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { compareRepositoryStates, verifyBaseline } from '../lib/baseline.mjs';

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function createRepository(t) {
  const repositoryPath = mkdtempSync(join(tmpdir(), 'qa-baseline-'));

  t.after(() => {
    rmSync(repositoryPath, {
      recursive: true,
      force: true,
      maxRetries: 3,
    });
  });

  git(repositoryPath, ['init', '-b', 'qa-test']);
  git(repositoryPath, ['config', 'user.name', 'QA Test']);
  git(repositoryPath, ['config', 'user.email', 'qa@example.invalid']);
  git(repositoryPath, ['config', 'commit.gpgsign', 'false']);

  writeFileSync(join(repositoryPath, 'fixture.txt'), 'synthetic fixture\n');

  git(repositoryPath, ['add', 'fixture.txt']);
  git(repositoryPath, ['commit', '--no-verify', '-m', 'Synthetic baseline']);

  return {
    repositoryPath,
    expectedCommit: git(repositoryPath, ['rev-parse', 'HEAD']),
    expectedBranch: 'qa-test',
  };
}

test('BASE-T01: accepts correct commit and branch', (t) => {
  const result = verifyBaseline(createRepository(t));

  assert.equal(result.passed, true);
  assert.equal(result.clean, true);
  assert.equal(result.checks.commitMatches, true);
  assert.equal(result.checks.branchMatches, true);
});

test('BASE-T02: rejects incorrect commit', (t) => {
  const options = createRepository(t);
  const result = verifyBaseline({
    ...options,
    expectedCommit: '0'.repeat(40),
  });

  assert.equal(result.passed, false);
  assert.equal(result.checks.commitMatches, false);
});

test('BASE-T03: rejects incorrect branch', (t) => {
  const result = verifyBaseline({
    ...createRepository(t),
    expectedBranch: 'wrong-branch',
  });

  assert.equal(result.passed, false);
  assert.equal(result.checks.branchMatches, false);
});

test('BASE-T04: rejects dirty working tree', (t) => {
  const options = createRepository(t);

  writeFileSync(join(options.repositoryPath, 'dirty.txt'), 'untracked');

  const result = verifyBaseline(options);

  assert.equal(result.passed, false);
  assert.equal(result.clean, false);
  assert.equal(result.checks.cleanlinessSatisfied, false);
});

test('BASE-T05: permits dirty tree when explicitly configured', (t) => {
  const options = createRepository(t);

  writeFileSync(join(options.repositoryPath, 'dirty.txt'), 'untracked');

  const result = verifyBaseline({
    ...options,
    requireClean: false,
  });

  assert.equal(result.passed, true);
  assert.equal(result.clean, false);
});

test('BASE-T06: rejects invalid commit SHA', () => {
  assert.throws(
    () =>
      verifyBaseline({
        expectedCommit: '1234567',
        expectedBranch: 'qa-test',
      }),
    /full 40-character Git SHA/,
  );
});

test('BASE-T07: rejects missing expected branch', () => {
  assert.throws(
    () =>
      verifyBaseline({
        expectedCommit: 'a'.repeat(40),
      }),
    /Expected branch must be specified/,
  );
});

test('BASE-T08: rejects invalid cleanliness option', () => {
  assert.throws(
    () =>
      verifyBaseline({
        expectedCommit: 'a'.repeat(40),
        expectedBranch: 'qa-test',
        requireClean: 'false',
      }),
    /requireClean must be a boolean/,
  );
});

test('BASE-T09: rejects non-repository directory', (t) => {
  const repositoryPath = mkdtempSync(join(tmpdir(), 'qa-nonrepo-'));

  t.after(() => {
    rmSync(repositoryPath, { recursive: true, force: true });
  });

  assert.throws(() =>
    verifyBaseline({
      repositoryPath,
      expectedCommit: 'a'.repeat(40),
      expectedBranch: 'qa-test',
    }),
  );
});

test('BASE-T10: rejects repository subdirectory', (t) => {
  const options = createRepository(t);
  const subdirectory = join(options.repositoryPath, 'nested');

  mkdirSync(subdirectory);

  assert.throws(
    () =>
      verifyBaseline({
        ...options,
        repositoryPath: subdirectory,
      }),
    /worktree root/,
  );
});

test('BASE-T11: rejects unexpected detached HEAD', (t) => {
  const options = createRepository(t);

  git(options.repositoryPath, ['checkout', '--detach', options.expectedCommit]);

  const result = verifyBaseline(options);

  assert.equal(result.passed, false);
  assert.equal(result.actualBranch, 'HEAD');
  assert.equal(result.checks.branchMatches, false);
});

const TEST_REMOTE = 'https://example.invalid/qa-library.git';

test('BASE-T12: accepts matching remote URL', (t) => {
  const options = createRepository(t);

  git(options.repositoryPath, ['remote', 'add', 'origin', TEST_REMOTE]);

  const result = verifyBaseline({
    ...options,
    expectedRemote: TEST_REMOTE,
  });

  assert.equal(result.passed, true);
  assert.equal(result.checks.remoteMatches, true);
  assert.equal(result.actualRemote, TEST_REMOTE);
});

test('BASE-T13: rejects mismatched remote URL', (t) => {
  const options = createRepository(t);

  git(options.repositoryPath, ['remote', 'add', 'origin', TEST_REMOTE]);

  const result = verifyBaseline({
    ...options,
    expectedRemote: 'https://example.invalid/wrong-library.git',
  });

  assert.equal(result.passed, false);
  assert.equal(result.checks.remoteMatches, false);
});

test('BASE-T14: rejects missing required remote', (t) => {
  const options = createRepository(t);

  assert.throws(() =>
    verifyBaseline({
      ...options,
      expectedRemote: TEST_REMOTE,
    }),
  );
});

test('BASE-T15: rejects invalid expected remote values', (t) => {
  const options = createRepository(t);

  for (const expectedRemote of ['', '   ', null, 123, false]) {
    assert.throws(
      () => verifyBaseline({ ...options, expectedRemote }),
      /Expected remote must be a non-empty string/,
    );
  }
});

test('BASE-T16: permits omitted remote verification', (t) => {
  const result = verifyBaseline(createRepository(t));

  assert.equal(result.passed, true);
  assert.equal(result.actualRemote, null);
  assert.equal(result.checks.remoteMatches, true);
});

test('BASE-T17: ignores inherited GIT_DIR', (t) => {
  const options = createRepository(t);
  const other = createRepository(t);

  writeFileSync(join(other.repositoryPath, 'fixture.txt'), 'different fixture\n');

  git(other.repositoryPath, ['add', 'fixture.txt']);
  git(other.repositoryPath, ['commit', '--no-verify', '-m', 'Different baseline']);

  assert.notEqual(git(other.repositoryPath, ['rev-parse', 'HEAD']), options.expectedCommit);

  const previous = process.env.GIT_DIR;

  try {
    process.env.GIT_DIR = join(other.repositoryPath, '.git');

    const result = verifyBaseline(options);

    assert.equal(result.passed, true);
    assert.equal(result.actualCommit, options.expectedCommit);
  } finally {
    if (previous === undefined) {
      delete process.env.GIT_DIR;
    } else {
      process.env.GIT_DIR = previous;
    }
  }
});

test('BASE-T18: ignores inherited GIT_WORK_TREE', (t) => {
  const options = createRepository(t);
  const other = createRepository(t);

  writeFileSync(join(other.repositoryPath, 'fixture.txt'), 'different fixture\n');

  git(other.repositoryPath, ['add', 'fixture.txt']);
  git(other.repositoryPath, ['commit', '--no-verify', '-m', 'Different baseline']);

  assert.notEqual(git(other.repositoryPath, ['rev-parse', 'HEAD']), options.expectedCommit);

  const previous = process.env.GIT_WORK_TREE;

  try {
    process.env.GIT_WORK_TREE = other.repositoryPath;

    const result = verifyBaseline(options);

    assert.equal(result.passed, true);
    assert.equal(result.clean, true);
  } finally {
    if (previous === undefined) {
      delete process.env.GIT_WORK_TREE;
    } else {
      process.env.GIT_WORK_TREE = previous;
    }
  }
});

test('BASE-T19: confirms stable clean repository', (t) => {
  const result = verifyBaseline(createRepository(t));

  assert.equal(result.checks.repositoryStable, true);
  assert.equal(result.clean, true);
  assert.equal(result.passed, true);
});

test('BASE-T20: confirms stable but dirty repository', (t) => {
  const options = createRepository(t);

  writeFileSync(join(options.repositoryPath, 'dirty.txt'), 'untracked');

  const result = verifyBaseline(options);

  assert.equal(result.checks.repositoryStable, true);
  assert.equal(result.clean, false);
  assert.equal(result.passed, false);
});

const INITIAL_STATE = Object.freeze({
  commit: 'a'.repeat(40),
  branch: 'qa-test',
  status: '',
  remote: TEST_REMOTE,
});

test('BASE-T21: detects changed commit', () => {
  const final = {
    ...INITIAL_STATE,
    commit: 'b'.repeat(40),
  };

  assert.equal(compareRepositoryStates(INITIAL_STATE, final), false);
});

test('BASE-T22: detects changed branch', () => {
  const final = {
    ...INITIAL_STATE,
    branch: 'different-branch',
  };

  assert.equal(compareRepositoryStates(INITIAL_STATE, final), false);
});

test('BASE-T23: detects changed working-tree status', () => {
  const final = {
    ...INITIAL_STATE,
    status: '?? dirty.txt',
  };

  assert.equal(compareRepositoryStates(INITIAL_STATE, final), false);
});

test('BASE-T24: detects changed remote URL', () => {
  const final = {
    ...INITIAL_STATE,
    remote: 'https://example.invalid/different.git',
  };

  assert.equal(compareRepositoryStates(INITIAL_STATE, final), false);
});
