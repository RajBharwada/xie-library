import { accessSync, constants, lstatSync, readdirSync } from 'node:fs';

import { join } from 'node:path';

import { assertSchemaTestDockerConfigDirectory } from './schema-test-docker-config.js';

export const SCHEMA_TEST_PLUGIN_DIRECTORIES = Object.freeze([
  '/usr/local/lib/docker/cli-plugins',
  '/usr/local/libexec/docker/cli-plugins',
  '/usr/lib/docker/cli-plugins',
  '/usr/libexec/docker/cli-plugins',
]);

export const SCHEMA_TEST_APPROVED_PLUGINS = Object.freeze([
  'docker-buildx',
  'docker-compose',
  'docker-trust',
]);

const REQUIRED_PLUGINS = Object.freeze(['docker-buildx', 'docker-compose']);

function identity(info) {
  return [info.dev, info.ino, info.uid, info.gid, info.mode, info.size, info.mtimeNs, info.ctimeNs];
}

function equalValues(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function trustedDirectory(info) {
  return (
    info.isDirectory() && !info.isSymbolicLink() && info.uid === 0n && (info.mode & 0o022n) === 0n
  );
}

function trustedExecutable(info) {
  return (
    info.isFile() &&
    !info.isSymbolicLink() &&
    info.uid === 0n &&
    (info.mode & 0o022n) === 0n &&
    (info.mode & 0o100n) !== 0n &&
    (info.mode & 0o7000n) === 0n
  );
}

function snapshot() {
  const result = new Map();
  const found = new Set();

  function record(key, values) {
    const previous = result.get(key);

    if (previous !== undefined && !equalValues(previous, values)) {
      throw new Error('Plugin filesystem identity changed');
    }

    result.set(key, values);
  }

  function inspectDirectory(directory) {
    const components = directory.split('/').filter(Boolean);
    let current = '/';

    for (const component of ['', ...components]) {
      if (component) {
        current = join(current, component);
      }

      let info;

      try {
        info = lstatSync(current, { bigint: true });
      } catch (error) {
        if (error?.code !== 'ENOENT' || current === '/') {
          throw error;
        }

        record(current, ['absent']);
        return false;
      }

      if (!trustedDirectory(info)) {
        throw new Error('Untrusted plugin directory');
      }

      record(current, identity(info));
    }

    return true;
  }

  for (const directory of SCHEMA_TEST_PLUGIN_DIRECTORIES) {
    if (!inspectDirectory(directory)) {
      continue;
    }

    const names = readdirSync(directory).sort();

    record(`${directory}:entries`, names);

    for (const name of names) {
      if (!name.startsWith('docker-')) {
        continue;
      }

      const path = join(directory, name);

      if (!SCHEMA_TEST_APPROVED_PLUGINS.includes(name)) {
        throw new Error('Unexpected Docker plugin');
      }

      if (found.has(name)) {
        throw new Error('Duplicate Docker plugin installation');
      }

      const info = lstatSync(path, { bigint: true });

      if (!trustedExecutable(info)) {
        throw new Error('Untrusted Docker plugin');
      }

      accessSync(path, constants.X_OK);

      record(path, identity(info));
      found.add(name);
    }
  }

  for (const name of REQUIRED_PLUGINS) {
    if (!found.has(name)) {
      throw new Error('Required Docker plugin missing');
    }
  }

  return result;
}

function equalSnapshots(before, after) {
  if (before.size !== after.size) {
    return false;
  }

  for (const [key, left] of before) {
    const right = after.get(key);

    if (!right || !equalValues(left, right)) {
      return false;
    }
  }

  return true;
}

export function assertSchemaTestDockerPluginTrust() {
  try {
    assertSchemaTestDockerConfigDirectory();

    const before = snapshot();
    const after = snapshot();

    if (!equalSnapshots(before, after)) {
      throw new Error('Docker plugin discovery changed');
    }

    assertSchemaTestDockerConfigDirectory();

    return SCHEMA_TEST_APPROVED_PLUGINS;
  } catch {
    throw new Error('Schema-test Docker plugin trust validation failed');
  }
}
