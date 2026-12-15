import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';

function git(cwd, args) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_')),
  );

  env.GIT_OPTIONAL_LOCKS = '0';
  env.GIT_TERMINAL_PROMPT = '0';

  return execFileSync('git', args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function compareRepositoryStates(initial, final) {
  return (
    initial.commit === final.commit &&
    initial.branch === final.branch &&
    initial.status === final.status &&
    initial.remote === final.remote
  );
}

export function verifyBaseline({
  repositoryPath,
  expectedCommit,
  expectedBranch,
  expectedRemote,
  requireClean = true,
}) {
  if (typeof expectedCommit !== 'string' || !/^[a-f0-9]{40}$/.test(expectedCommit)) {
    throw new Error('Expected commit must be a full 40-character Git SHA');
  }

  if (typeof expectedBranch !== 'string' || !expectedBranch.trim()) {
    throw new Error('Expected branch must be specified');
  }

  if (typeof requireClean !== 'boolean') {
    throw new Error('requireClean must be a boolean');
  }

  if (
    expectedRemote !== undefined &&
    (typeof expectedRemote !== 'string' || !expectedRemote.trim())
  ) {
    throw new Error('Expected remote must be a non-empty string');
  }

  const cwd = realpathSync(resolve(repositoryPath));
  const repositoryRoot = realpathSync(git(cwd, ['rev-parse', '--show-toplevel']));

  if (cwd !== repositoryRoot) {
    throw new Error('Repository path must identify the worktree root');
  }

  const actualCommit = git(cwd, ['rev-parse', 'HEAD']);
  const actualBranch = git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const status = git(cwd, ['status', '--porcelain=v1', '--untracked-files=all']);

  const clean = status.length === 0;

  const actualRemote =
    expectedRemote === undefined ? null : git(cwd, ['remote', 'get-url', 'origin']);

  const finalCommit = git(cwd, ['rev-parse', 'HEAD']);
  const finalBranch = git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const finalStatus = git(cwd, ['status', '--porcelain=v1', '--untracked-files=all']);

  const finalRemote =
    expectedRemote === undefined ? null : git(cwd, ['remote', 'get-url', 'origin']);

  const repositoryStable = compareRepositoryStates(
    {
      commit: actualCommit,
      branch: actualBranch,
      status,
      remote: actualRemote,
    },
    {
      commit: finalCommit,
      branch: finalBranch,
      status: finalStatus,
      remote: finalRemote,
    },
  );

  const checks = {
    commitMatches: actualCommit === expectedCommit,
    branchMatches: actualBranch === expectedBranch,
    cleanlinessSatisfied: !requireClean || clean,
    remoteMatches: expectedRemote === undefined || actualRemote === expectedRemote,
    repositoryStable,
  };

  return {
    repositoryRoot,
    expectedCommit,
    actualCommit,
    expectedBranch,
    actualBranch,
    expectedRemote,
    actualRemote,
    requireClean,
    clean,
    checks,
    passed: Object.values(checks).every(Boolean),
  };
}
