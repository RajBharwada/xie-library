import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCoreRuntimeSourceManifest } from './core-runtime-source-manifest.js';

import { assertSchemaTestTrustedExecutable } from './schema-test-executable-trust.js';

import { assertSchemaTestDockerConfigDirectory } from './schema-test-docker-config.js';

import { assertSchemaTestDockerPluginTrust } from './schema-test-docker-plugin-trust.js';

const repositoryRoot = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));

const imageRepository = 'xie-library-schema-test-core-management-api';

const latestReference = `${imageRepository}:latest`;

const digestLabel = 'org.xie.library.core.source-sha256';

const versionLabel = 'org.xie.library.core.manifest-version';

const imageIdPattern = /^sha256:[a-f0-9]{64}$/;

const executionEnvironment = Object.freeze({
  PATH: '/usr/bin:/bin',
  LANG: 'C',
  LC_ALL: 'C',
  TZ: 'UTC',
});

function hash(content) {
  return createHash('sha256').update(content).digest('hex');
}

function writeNew(path, content) {
  writeFileSync(path, content, {
    flag: 'wx',
    mode: 0o600,
  });
}

function writeJson(path, value) {
  writeNew(path, `${JSON.stringify(value, null, 2)}\n`);
}

function assertPrivateDirectory(path) {
  const info = lstatSync(path);

  assert(info.isDirectory());
  assert(!info.isSymbolicLink());
  assert.equal(realpathSync(path), path);
  assert.equal(info.uid, process.getuid());
  assert.equal(info.mode & 0o077, 0);
}

function collectFiles(root, directory = root) {
  const result = [];

  for (const name of readdirSync(directory).sort()) {
    const path = join(directory, name);
    const info = lstatSync(path);

    assert(!info.isSymbolicLink());

    if (info.isDirectory()) {
      result.push(...collectFiles(root, path));
    } else {
      assert(info.isFile());
      result.push(relative(root, path));
    }
  }

  return result.sort();
}

export function prepareCoreBuildContext(root, context, manifest) {
  root = realpathSync(root);

  assertPrivateDirectory(context);
  assert.equal(readdirSync(context).length, 0);

  assert.equal(manifest.version, 1);
  assert.equal(manifest.algorithm, 'sha256');

  assert.deepEqual(manifest, createCoreRuntimeSourceManifest(root));

  for (const entry of manifest.files) {
    const source = resolve(root, entry.path);
    const destination = resolve(context, entry.path);

    assert(source.startsWith(`${root}${sep}`));
    assert(destination.startsWith(`${context}${sep}`));

    assert.equal(realpathSync(source), source);
    assert(lstatSync(source).isFile());

    const content = readFileSync(source);

    assert.equal(content.length, entry.bytes);
    assert.equal(hash(content), entry.sha256);

    mkdirSync(dirname(destination), {
      recursive: true,
      mode: 0o700,
    });

    writeNew(destination, content);
  }

  assert.deepEqual(collectFiles(context), manifest.files.map((entry) => entry.path).sort());

  assert.deepEqual(createCoreRuntimeSourceManifest(context), manifest);

  assert.deepEqual(createCoreRuntimeSourceManifest(root), manifest);

  return manifest.files.length;
}

function assertDockerTrust() {
  assertSchemaTestTrustedExecutable('node');
  assertSchemaTestTrustedExecutable('docker');

  assertSchemaTestDockerConfigDirectory();
  assertSchemaTestDockerPluginTrust();
}

function docker(config, args, options = {}) {
  assertDockerTrust();
  assertPrivateDirectory(config);

  const result = spawnSync(
    '/usr/bin/docker',
    ['--config', config, '--host', 'unix:///var/run/docker.sock', ...args],
    {
      cwd: repositoryRoot,
      env: executionEnvironment,
      encoding: 'utf8',
      stdio: options.inherit ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'],
      timeout: options.timeout ?? 60_000,
      maxBuffer: 8 * 1024 * 1024,
      killSignal: 'SIGTERM',
    },
  );

  if (result.error) {
    throw new Error(`Docker execution failed: ${args[0]}`, { cause: result.error });
  }

  if (result.status !== 0) {
    throw new Error(
      `Docker command failed: ${args[0]} ` + `(status=${result.status}, signal=${result.signal})`,
    );
  }

  assertDockerTrust();

  return result.stdout?.trim() ?? '';
}

function inspectImage(config, reference) {
  const result = JSON.parse(docker(config, ['image', 'inspect', reference]));

  assert.equal(result.length, 1);
  assert.match(result[0].Id, imageIdPattern);

  return result[0];
}

function findImage(config, reference) {
  const output = docker(config, [
    'image',
    'ls',
    '--no-trunc',
    '--filter',
    `reference=${reference}`,
    '--format',
    '{{.Repository}}:{{.Tag}} {{.ID}}',
  ]);

  const matches = output
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split(' '))
    .filter(([name]) => name === reference);

  assert(matches.length <= 1);

  if (matches.length === 0) {
    return null;
  }

  assert.match(matches[0][1], imageIdPattern);

  return inspectImage(config, reference);
}

export function assertCoreImageProvenance(image, manifest) {
  assert.match(image.Id, imageIdPattern);

  assert.equal(manifest.version, 1);
  assert.match(manifest.digest, /^[a-f0-9]{64}$/);

  assert.equal(
    image.Config?.Labels?.[digestLabel],
    manifest.digest,
    'Runtime source digest mismatch',
  );

  assert.equal(
    image.Config?.Labels?.[versionLabel],
    String(manifest.version),
    'Runtime manifest version mismatch',
  );

  assert.equal(image.Config?.User, 'node', 'Unexpected runtime image user');
}

function verifyRuntime(config, imageId) {
  const output = docker(
    config,
    [
      'run',
      '--rm',
      '--pull',
      'never',
      '--network',
      'none',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges:true',
      '--entrypoint',
      '/usr/local/bin/node',
      imageId,
      '--input-type=module',
      '-e',
      `
        import assert from 'node:assert/strict';
        import { accessSync, constants } from 'node:fs';
        import pg from 'pg';

        assert.equal(process.getuid(), 1000);
        assert.match(process.version, /^v22\\./);
        assert.equal(typeof pg.Client, 'function');

        accessSync(
          '/app/apps/api/dist/server.js',
          constants.R_OK,
        );

        accessSync(
          '/usr/bin/timeout',
          constants.X_OK,
        );

        console.log('CORE_RUNTIME_SMOKE_PASSED');
      `,
    ],
    { timeout: 120_000 },
  );

  assert.equal(output, 'CORE_RUNTIME_SMOKE_PASSED');
}

function assertBuildLock() {
  assert.equal(
    process.env.XIE_CORE_BUILD_LOCK_FD,
    '9',
    'Use the protected core runtime build launcher',
  );

  const git = spawnSync(
    '/usr/bin/git',
    ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    {
      cwd: repositoryRoot,
      env: executionEnvironment,
      encoding: 'utf8',
      timeout: 10_000,
    },
  );

  assert.ifError(git.error);
  assert.equal(git.status, 0);

  const commonDirectory = git.stdout.trim();
  const directoryInfo = lstatSync(commonDirectory);

  assert(directoryInfo.isDirectory());
  assert(!directoryInfo.isSymbolicLink());
  assert.equal(directoryInfo.uid, process.getuid());

  const lockPath = join(commonDirectory, 'xie-schema-test.lock');

  const pathInfo = lstatSync(lockPath);
  const descriptorInfo = fstatSync(9);

  assert(pathInfo.isFile());
  assert(!pathInfo.isSymbolicLink());
  assert(descriptorInfo.isFile());

  assert.equal(pathInfo.uid, process.getuid());
  assert.equal(pathInfo.mode & 0o077, 0);

  assert.equal(pathInfo.dev, descriptorInfo.dev);
  assert.equal(pathInfo.ino, descriptorInfo.ino);

  const lock = spawnSync('/usr/bin/flock', ['-n', '9'], {
    env: executionEnvironment,
    stdio: [
      'ignore',
      'ignore',
      'ignore',
      'ignore',
      'ignore',
      'ignore',
      'ignore',
      'ignore',
      'ignore',
      9,
    ],
    timeout: 10_000,
  });

  assert.ifError(lock.error);
  assert.equal(lock.status, 0, 'Core runtime build lock unavailable');
}

function main() {
  assert.equal(process.argv.length, 2);
  assert.equal(process.cwd(), repositoryRoot);
  assert.equal(typeof process.getuid, 'function');
  assert.notEqual(process.getuid(), 0);

  process.umask(0o077);

  assertBuildLock();

  const tmp = join(repositoryRoot, 'tmp');

  assertPrivateDirectory(tmp);
  assertDockerTrust();

  const evidence = mkdtempSync(join(tmp, 'core-runtime-build.'));

  assertPrivateDirectory(evidence);

  console.log(`EVIDENCE=${evidence}`);

  const context = join(evidence, 'context');
  const config = join(evidence, 'docker-config');

  mkdirSync(context, { mode: 0o700 });
  mkdirSync(config, { mode: 0o700 });

  const manifest = createCoreRuntimeSourceManifest();

  writeJson(join(evidence, 'runtime-source-manifest.json'), manifest);

  const count = prepareCoreBuildContext(repositoryRoot, context, manifest);

  console.log(`BUILD_CONTEXT_FILES=${count}`);
  console.log(`RUNTIME_SOURCE_DIGEST=${manifest.digest}`);

  const candidateReference = `${imageRepository}:candidate-${randomUUID()}`;

  assert.equal(findImage(config, candidateReference), null);

  docker(
    config,
    [
      'build',
      '--file',
      join(context, 'deploy/docker/api.Dockerfile'),
      '--label',
      `${digestLabel}=${manifest.digest}`,
      '--label',
      `${versionLabel}=${manifest.version}`,
      '--tag',
      candidateReference,
      context,
    ],
    {
      inherit: true,
      timeout: 30 * 60_000,
    },
  );

  const candidate = inspectImage(config, candidateReference);

  assertCoreImageProvenance(candidate, manifest);

  assert.deepEqual(createCoreRuntimeSourceManifest(context), manifest);

  assert.deepEqual(createCoreRuntimeSourceManifest(), manifest);

  verifyRuntime(config, candidate.Id);

  console.log('CORE_RUNTIME_SMOKE_PASSED');

  const previous = findImage(config, latestReference);

  let preservedReference = null;

  if (previous && previous.Id !== candidate.Id) {
    preservedReference = `${imageRepository}:preserved-${previous.Id.slice(7)}`;

    const existing = findImage(config, preservedReference);

    if (existing) {
      assert.equal(existing.Id, previous.Id);
    } else {
      docker(config, ['image', 'tag', previous.Id, preservedReference]);
    }

    assert.equal(inspectImage(config, preservedReference).Id, previous.Id);
  }

  writeJson(join(evidence, 'registration-plan.json'), {
    candidateReference,
    candidateImageId: candidate.Id,
    previousImageId: previous?.Id ?? null,
    preservedReference,
    destination: latestReference,
  });

  assert.equal(
    findImage(config, latestReference)?.Id ?? null,
    previous?.Id ?? null,
    'Acceptance image changed during registration',
  );

  assert.deepEqual(createCoreRuntimeSourceManifest(), manifest);

  docker(config, ['image', 'tag', candidate.Id, latestReference]);

  const registered = inspectImage(config, latestReference);

  assert.equal(registered.Id, candidate.Id);

  assertCoreImageProvenance(registered, manifest);

  assert.deepEqual(createCoreRuntimeSourceManifest(), manifest);

  writeJson(join(evidence, 'build-record.json'), {
    verdict: 'PASSED',
    manifestVersion: manifest.version,
    runtimeSourceDigest: manifest.digest,
    runtimeSourceFiles: count,
    imageId: registered.Id,
    imageReference: latestReference,
    candidateReference,
    previousImageId: previous?.Id ?? null,
    preservedReference,
    runtimeSmokePassed: true,
    recordedAtUtc: new Date().toISOString(),
  });

  console.log(`RUNTIME_IMAGE=${registered.Id}`);
  console.log(`IMAGE_REFERENCE=${latestReference}`);
  console.log('CORE_RUNTIME_IMAGE_BUILD_PASSED');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    console.error('CORE_RUNTIME_IMAGE_BUILD_FAILED');
    process.exitCode = 1;
  }
}
