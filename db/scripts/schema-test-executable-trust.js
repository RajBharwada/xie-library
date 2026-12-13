import { accessSync, constants, lstatSync } from 'node:fs';
import { dirname } from 'node:path';

export const SCHEMA_TEST_TRUSTED_EXECUTABLES = Object.freeze({
  bash: '/usr/bin/bash',
  node: '/usr/bin/node',
  docker: '/usr/bin/docker',
  sha256sum: '/usr/bin/sha256sum',
  env: '/usr/bin/env',
  compose: '/usr/libexec/docker/cli-plugins/docker-compose',
});

function assertRootOwnedDirectory(path) {
  const info = lstatSync(path);

  if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== 0 || (info.mode & 0o022) !== 0) {
    throw new Error('Untrusted executable ancestor');
  }

  return info;
}

function assertExecutableAncestors(path) {
  const ancestors = [];
  let current = dirname(path);

  while (true) {
    ancestors.push(current);

    const parent = dirname(current);

    if (parent === current) {
      break;
    }

    current = parent;
  }

  return ancestors.reverse().map((ancestor) => ({
    path: ancestor,
    info: assertRootOwnedDirectory(ancestor),
  }));
}

function assertRootOwnedExecutable(path) {
  const info = lstatSync(path);

  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    info.uid !== 0 ||
    (info.mode & 0o022) !== 0 ||
    (info.mode & 0o100) === 0 ||
    (info.mode & 0o7000) !== 0
  ) {
    throw new Error('Untrusted executable file');
  }

  return info;
}

function sameIdentity(before, after) {
  return ['dev', 'ino', 'uid', 'gid', 'mode', 'size', 'mtimeMs', 'ctimeMs'].every(
    (key) => before[key] === after[key],
  );
}

function sameAncestors(before, after) {
  return (
    before.length === after.length &&
    before.every(
      (entry, index) =>
        entry.path === after[index].path && sameIdentity(entry.info, after[index].info),
    )
  );
}

export function assertSchemaTestTrustedExecutable(name) {
  if (typeof name !== 'string' || !Object.hasOwn(SCHEMA_TEST_TRUSTED_EXECUTABLES, name)) {
    throw new Error('Unsupported schema-test executable');
  }

  const path = SCHEMA_TEST_TRUSTED_EXECUTABLES[name];

  try {
    const ancestorsBefore = assertExecutableAncestors(path);

    const before = assertRootOwnedExecutable(path);

    accessSync(path, constants.X_OK);

    const ancestorsAfter = assertExecutableAncestors(path);

    const after = assertRootOwnedExecutable(path);

    accessSync(path, constants.X_OK);

    if (!sameAncestors(ancestorsBefore, ancestorsAfter)) {
      throw new Error('Executable ancestor identity changed');
    }

    if (
      before.dev !== after.dev ||
      before.ino !== after.ino ||
      before.uid !== after.uid ||
      before.gid !== after.gid ||
      before.mode !== after.mode ||
      before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs ||
      before.ctimeMs !== after.ctimeMs
    ) {
      throw new Error('Executable identity changed');
    }

    return path;
  } catch {
    throw new Error('Schema-test executable trust validation failed');
  }
}
