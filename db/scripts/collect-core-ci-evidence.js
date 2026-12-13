import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));

const sha256Pattern = /^[a-f0-9]{64}$/;
const imageIdPattern = /^sha256:[a-f0-9]{64}$/;
const commitPattern = /^[a-f0-9]{40}$/;

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function readRestrictedFile(directory, filename, maxBytes = 65536) {
  assert.match(filename, /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/);

  const location = path.join(directory, filename);

  const descriptor = fs.openSync(location, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);

  try {
    const metadata = fs.fstatSync(descriptor);

    assert(metadata.isFile(), 'Expected a regular evidence file');
    assert.equal(metadata.uid, process.getuid());
    assert.equal(metadata.nlink, 1);
    assert.equal(metadata.mode & 0o077, 0);
    assert(metadata.size <= maxBytes, 'Evidence file exceeds limit');

    const content = fs.readFileSync(descriptor);

    assert(content.length <= maxBytes);

    return content.toString('utf8');
  } finally {
    fs.closeSync(descriptor);
  }
}

function validatePrivateDirectory(directory) {
  const metadata = fs.lstatSync(directory);

  assert(metadata.isDirectory());
  assert(!metadata.isSymbolicLink());
  assert.equal(metadata.uid, process.getuid());
  assert.equal(metadata.mode & 0o777, 0o700);
  assert.equal(fs.realpathSync(directory), directory);
}

function parseExitStatus(value) {
  const normalized = value.trim();

  assert.match(normalized, /^(0|[1-9][0-9]{0,2})$/);

  const result = Number(normalized);

  assert(result <= 255);

  return result;
}

function verifyAcceptanceChecksums(directory, checksumRecord) {
  const required = new Set([
    'runtime-source-digest.txt',
    'runtime-manifest-version.txt',
    'image-id.txt',
    'integration-exit-status.txt',
    'cleanup-status.txt',
    'integration.log',
    'foundation.before.json',
    'foundation.after.json',
  ]);

  const seen = new Set();

  const lines = checksumRecord.split(/\r?\n/).filter((line) => line.length > 0);

  assert(lines.length > 0);
  assert(lines.length <= 128);

  for (const line of lines) {
    const match = /^([a-f0-9]{64}) [ *](?:\.\/)?([a-zA-Z0-9][a-zA-Z0-9._-]*)$/.exec(line);

    assert(match, 'Malformed evidence checksum entry');

    const [, expectedDigest, filename] = match;

    assert.notEqual(filename, 'acceptance-checksums.sha256');
    assert(!seen.has(filename), 'Duplicate evidence checksum entry');

    seen.add(filename);

    const location = path.join(directory, filename);

    const descriptor = fs.openSync(
      location,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
    );

    try {
      const metadata = fs.fstatSync(descriptor);

      assert(metadata.isFile());
      assert.equal(metadata.uid, process.getuid());
      assert.equal(metadata.nlink, 1);
      assert.equal(metadata.mode & 0o077, 0);
      assert(metadata.size <= 8 * 1024 * 1024);

      const content = fs.readFileSync(descriptor);

      assert(content.length <= 8 * 1024 * 1024);

      assert.equal(digest(content), expectedDigest, 'Evidence checksum mismatch');
    } finally {
      fs.closeSync(descriptor);
    }
  }

  for (const filename of required) {
    assert(seen.has(filename), 'Missing mandatory evidence checksum');
  }

  return seen.size;
}

export function summarizeAcceptance(directory) {
  validatePrivateDirectory(directory);

  const sourceDigest = readRestrictedFile(directory, 'runtime-source-digest.txt').trim();

  const imageId = readRestrictedFile(directory, 'image-id.txt').trim();

  const manifestVersion = readRestrictedFile(directory, 'runtime-manifest-version.txt').trim();

  assert.match(sourceDigest, sha256Pattern);
  assert.match(imageId, imageIdPattern);
  assert.equal(manifestVersion, '1');

  const integrationExitStatus = parseExitStatus(
    readRestrictedFile(directory, 'integration-exit-status.txt'),
  );

  const cleanupExitStatus = parseExitStatus(readRestrictedFile(directory, 'cleanup-status.txt'));

  const integrationLog = readRestrictedFile(directory, 'integration.log', 4 * 1024 * 1024);

  const repositoryMarker = /^CORE_MANAGEMENT_CHECKS=29$/m.test(integrationLog);

  const httpMarker = /^CORE_HTTP_RUNTIME_CHECKS=32$/m.test(integrationLog);

  assert.notEqual(
    repositoryMarker,
    httpMarker,
    'Unable to identify exactly one completed acceptance suite',
  );

  const suite = repositoryMarker ? 'repository' : 'http';
  const expectedChecks = repositoryMarker ? 29 : 32;

  const successMarker = repositoryMarker
    ? 'LIVE_CORE_MANAGEMENT_PASSED'
    : 'LIVE_CORE_HTTP_RUNTIME_PASSED';

  const containerMarker = repositoryMarker
    ? 'LIVE_CORE_CONTAINER_EXECUTION_PASSED'
    : 'LIVE_CORE_HTTP_CONTAINER_EXECUTION_PASSED';

  const lines = integrationLog.split(/\r?\n/);

  const checkNumbers = lines
    .map((line) => /^PASS ([0-9]+):/.exec(line))
    .filter(Boolean)
    .map((match) => Number(match[1]));

  assert.deepEqual(
    checkNumbers,
    Array.from({ length: expectedChecks }, (_, index) => index + 1),
  );

  assert(lines.includes(successMarker));
  assert(lines.includes(containerMarker));

  assert.equal(integrationExitStatus, 0);
  assert.equal(cleanupExitStatus, 0);

  const before = readRestrictedFile(directory, 'foundation.before.json');

  const after = readRestrictedFile(directory, 'foundation.after.json');

  assert.deepEqual(JSON.parse(before), JSON.parse(after));

  const checksumRecord = readRestrictedFile(directory, 'acceptance-checksums.sha256');

  verifyAcceptanceChecksums(directory, checksumRecord);

  return {
    suite,
    expectedChecks,
    verifiedChecks: checkNumbers.length,
    integrationExitStatus,
    cleanupExitStatus,
    databaseFoundation: 'RESTORED',
    runtimeManifestVersion: 1,
    runtimeSourceDigest: sourceDigest,
    runtimeImageId: imageId,
    acceptanceRecordDigest: digest(checksumRecord),
  };
}

export function collectEvidence(root, commit) {
  assert.match(commit, commitPattern);

  const canonicalRoot = fs.realpathSync(root);

  const temporaryRoot = path.join(canonicalRoot, 'tmp');

  validatePrivateDirectory(temporaryRoot);

  const directories = fs
    .readdirSync(temporaryRoot, { withFileTypes: true })
    .filter((entry) => /^core-management-live\.[a-zA-Z0-9]+$/.test(entry.name));

  assert.equal(directories.length, 2, 'Expected exactly two hosted core acceptance directories');

  const suites = directories.map((entry) => {
    assert(entry.isDirectory());
    assert(!entry.isSymbolicLink());

    return summarizeAcceptance(path.join(temporaryRoot, entry.name));
  });

  suites.sort((left, right) => left.suite.localeCompare(right.suite));

  assert.deepEqual(
    suites.map((suite) => suite.suite),
    ['http', 'repository'],
  );

  assert.equal(suites[0].runtimeImageId, suites[1].runtimeImageId);

  assert.equal(suites[0].runtimeSourceDigest, suites[1].runtimeSourceDigest);

  return {
    schemaVersion: 1,
    commit,
    verdict: 'PASSED',
    totalVerifiedChecks: 61,
    suites,
  };
}

function main() {
  assert.equal(process.argv.length, 3);

  const commit = process.argv[2];

  assert.equal(fs.realpathSync(process.cwd()), fs.realpathSync(repositoryRoot));

  const summary = collectEvidence(repositoryRoot, commit);

  const destination = path.join(repositoryRoot, 'tmp', 'core-ci-public-evidence');

  fs.mkdirSync(destination, { mode: 0o700 });

  const output = path.join(destination, 'summary.json');

  fs.writeFileSync(output, `${JSON.stringify(summary, null, 2)}\n`, {
    mode: 0o600,
    flag: 'wx',
  });

  console.log('CORE_CI_EVIDENCE_COLLECTED');
  console.log('CORE_CI_VERIFIED_CHECKS=61');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch {
    console.error('CORE_CI_EVIDENCE_COLLECTION_FAILED');
    process.exitCode = 1;
  }
}
