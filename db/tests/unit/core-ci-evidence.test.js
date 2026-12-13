import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { collectEvidence, summarizeAcceptance } from '../../scripts/collect-core-ci-evidence.js';

const commit = 'a'.repeat(40);
const sourceDigest = 'b'.repeat(64);
const imageId = `sha256:${'c'.repeat(64)}`;

let root;
let temporaryRoot;
let repository;
let http;

function write(directory, filename, value) {
  fs.writeFileSync(path.join(directory, filename), value, { mode: 0o600 });
}

function sealEvidence(directory) {
  const filenames = [
    'runtime-source-digest.txt',
    'runtime-manifest-version.txt',
    'image-id.txt',
    'integration-exit-status.txt',
    'cleanup-status.txt',
    'integration.log',
    'foundation.before.json',
    'foundation.after.json',
  ];

  const checksums = filenames.map((filename) => {
    const content = fs.readFileSync(path.join(directory, filename));

    const digest = createHash('sha256').update(content).digest('hex');

    return `${digest}  ./${filename}`;
  });

  write(directory, 'acceptance-checksums.sha256', `${checksums.join('\n')}\n`);
}

function createSuite(name, suite) {
  const directory = path.join(temporaryRoot, name);

  fs.mkdirSync(directory, { mode: 0o700 });

  const count = suite === 'repository' ? 29 : 32;

  const marker =
    suite === 'repository' ? 'CORE_MANAGEMENT_CHECKS=29' : 'CORE_HTTP_RUNTIME_CHECKS=32';

  const success =
    suite === 'repository' ? 'LIVE_CORE_MANAGEMENT_PASSED' : 'LIVE_CORE_HTTP_RUNTIME_PASSED';

  const container =
    suite === 'repository'
      ? 'LIVE_CORE_CONTAINER_EXECUTION_PASSED'
      : 'LIVE_CORE_HTTP_CONTAINER_EXECUTION_PASSED';

  const log = [
    ...Array.from({ length: count }, (_, index) => `PASS ${index + 1}: Synthetic check`),
    marker,
    success,
    container,
    'PRIVATE_TEST_SENTINEL_MUST_NOT_BE_EXPORTED',
  ].join('\n');

  write(directory, 'runtime-source-digest.txt', sourceDigest);
  write(directory, 'image-id.txt', imageId);
  write(directory, 'runtime-manifest-version.txt', '1');
  write(directory, 'integration-exit-status.txt', '0');
  write(directory, 'cleanup-status.txt', '0');
  write(directory, 'integration.log', log);

  const foundation = JSON.stringify({
    people: 0,
    visits: 0,
    syntheticPrivateValue: 'DO_NOT_EXPORT_FOUNDATION',
  });

  write(directory, 'foundation.before.json', foundation);
  write(directory, 'foundation.after.json', foundation);

  sealEvidence(directory);

  write(directory, '.env.schema-test', 'PRIVATE_CREDENTIAL_SENTINEL=never-export');

  write(directory, 'cleanup.sql', 'PRIVATE_SQL_SENTINEL');

  return directory;
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'core-ci-evidence-test-'));

  temporaryRoot = path.join(root, 'tmp');

  fs.mkdirSync(temporaryRoot, { mode: 0o700 });

  repository = createSuite('core-management-live.repository1', 'repository');

  http = createSuite('core-management-live.http1', 'http');
});

afterEach(() => {
  if (root) {
    fs.rmSync(root, {
      recursive: true,
      force: true,
    });
  }
});

describe('Restricted core CI evidence', () => {
  it('collects exactly 61 verified checks', () => {
    const result = collectEvidence(root, commit);

    expect(result.verdict).toBe('PASSED');
    expect(result.totalVerifiedChecks).toBe(61);
    expect(result.suites).toHaveLength(2);

    expect(result.suites.map((suite) => suite.verifiedChecks)).toEqual([32, 29]);
  });

  it('exports only explicitly allowed metadata', () => {
    const result = collectEvidence(root, commit);

    expect(Object.keys(result).sort()).toEqual(
      ['schemaVersion', 'commit', 'verdict', 'totalVerifiedChecks', 'suites'].sort(),
    );

    for (const suite of result.suites) {
      expect(Object.keys(suite).sort()).toEqual(
        [
          'suite',
          'expectedChecks',
          'verifiedChecks',
          'integrationExitStatus',
          'cleanupExitStatus',
          'databaseFoundation',
          'runtimeManifestVersion',
          'runtimeSourceDigest',
          'runtimeImageId',
          'acceptanceRecordDigest',
        ].sort(),
      );
    }
  });

  it('does not export private log contents', () => {
    expect(JSON.stringify(collectEvidence(root, commit))).not.toContain(
      'PRIVATE_TEST_SENTINEL_MUST_NOT_BE_EXPORTED',
    );
  });

  it('does not export database foundation contents', () => {
    expect(JSON.stringify(collectEvidence(root, commit))).not.toContain('DO_NOT_EXPORT_FOUNDATION');
  });

  it('does not export credentials or cleanup SQL', () => {
    const result = JSON.stringify(collectEvidence(root, commit));

    expect(result).not.toContain('PRIVATE_CREDENTIAL_SENTINEL');

    expect(result).not.toContain('PRIVATE_SQL_SENTINEL');
  });

  it('rejects invalid commit identifiers', () => {
    expect(() => collectEvidence(root, 'invalid')).toThrow();
  });

  it('rejects failed integration execution', () => {
    write(repository, 'integration-exit-status.txt', '1');

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects failed cleanup execution', () => {
    write(repository, 'cleanup-status.txt', '1');

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects unsupported manifest versions', () => {
    write(repository, 'runtime-manifest-version.txt', '2');

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects malformed source digests', () => {
    write(repository, 'runtime-source-digest.txt', 'invalid');

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects malformed image identifiers', () => {
    write(repository, 'image-id.txt', 'latest');

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects different runtime images between suites', () => {
    write(http, 'image-id.txt', `sha256:${'e'.repeat(64)}`);

    expect(() => collectEvidence(root, commit)).toThrow();
  });

  it('rejects different source digests between suites', () => {
    write(http, 'runtime-source-digest.txt', 'f'.repeat(64));

    expect(() => collectEvidence(root, commit)).toThrow();
  });

  it('rejects incomplete acceptance checks', () => {
    const location = path.join(repository, 'integration.log');

    const log = fs.readFileSync(location, 'utf8');

    write(repository, 'integration.log', log.replace('PASS 29: Synthetic check\n', ''));

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects duplicate acceptance checks', () => {
    fs.appendFileSync(path.join(repository, 'integration.log'), '\nPASS 29: Duplicate\n');

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects missing container completion markers', () => {
    const location = path.join(repository, 'integration.log');

    const log = fs.readFileSync(location, 'utf8');

    write(repository, 'integration.log', log.replace('LIVE_CORE_CONTAINER_EXECUTION_PASSED', ''));

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects changed database foundation records', () => {
    write(repository, 'foundation.after.json', '{"people":1}');

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects missing checksum records', () => {
    fs.unlinkSync(path.join(repository, 'acceptance-checksums.sha256'));

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects symbolic links in evidence files', () => {
    const location = path.join(repository, 'runtime-source-digest.txt');

    fs.unlinkSync(location);

    fs.symlinkSync(path.join(http, 'runtime-source-digest.txt'), location);

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects publicly readable evidence files', () => {
    fs.chmodSync(path.join(repository, 'image-id.txt'), 0o644);

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects nonprivate evidence directories', () => {
    fs.chmodSync(repository, 0o755);

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects unexpected additional acceptance directories', () => {
    createSuite('core-management-live.additional1', 'repository');

    expect(() => collectEvidence(root, commit)).toThrow();
  });

  it('rejects oversized evidence files', () => {
    write(repository, 'runtime-source-digest.txt', 'a'.repeat(65537));

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects missing acceptance suites', () => {
    fs.renameSync(http, path.join(temporaryRoot, 'preserved-http'));

    expect(() => collectEvidence(root, commit)).toThrow();
  });
});

describe('Evidence checksum integrity', () => {
  function checksumPath() {
    return path.join(repository, 'acceptance-checksums.sha256');
  }

  function appendChecksum(line) {
    fs.appendFileSync(checksumPath(), `${line}\n`);
  }

  it('accepts independently verified evidence checksums', () => {
    expect(summarizeAcceptance(repository).verifiedChecks).toBe(29);
  });

  it('rejects modified evidence with otherwise valid markers', () => {
    fs.appendFileSync(path.join(repository, 'integration.log'), '\nModified evidence content\n');

    expect(() => summarizeAcceptance(repository)).toThrow(/checksum mismatch/i);
  });

  it('rejects malformed checksum entries', () => {
    appendChecksum('invalid-checksum-record');

    expect(() => summarizeAcceptance(repository)).toThrow(/malformed/i);
  });

  it('rejects duplicate checksum entries', () => {
    const first = fs.readFileSync(checksumPath(), 'utf8').split('\n')[0];

    appendChecksum(first);

    expect(() => summarizeAcceptance(repository)).toThrow(/duplicate/i);
  });

  it('rejects parent directory traversal', () => {
    appendChecksum(`${'a'.repeat(64)}  ../private.txt`);

    expect(() => summarizeAcceptance(repository)).toThrow(/malformed/i);
  });

  it('rejects absolute checksum paths', () => {
    appendChecksum(`${'a'.repeat(64)}  /private.txt`);

    expect(() => summarizeAcceptance(repository)).toThrow(/malformed/i);
  });

  it('rejects missing mandatory checksum coverage', () => {
    const record = fs
      .readFileSync(checksumPath(), 'utf8')
      .split('\n')
      .filter((line) => !line.endsWith('integration.log'))
      .join('\n');

    write(repository, 'acceptance-checksums.sha256', record);

    expect(() => summarizeAcceptance(repository)).toThrow(/missing mandatory/i);
  });

  it('rejects symbolic links in additional sealed files', () => {
    fs.symlinkSync(path.join(http, 'integration.log'), path.join(repository, 'additional.log'));

    appendChecksum(`${'a'.repeat(64)}  additional.log`);

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects missing files referenced by checksums', () => {
    appendChecksum(`${'a'.repeat(64)}  missing.log`);

    expect(() => summarizeAcceptance(repository)).toThrow();
  });

  it('rejects checksum records that reference themselves', () => {
    appendChecksum(`${'a'.repeat(64)}  acceptance-checksums.sha256`);

    expect(() => summarizeAcceptance(repository)).toThrow();
  });
});
