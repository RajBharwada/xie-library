import { lstatSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export const SCHEMA_TEST_DOCKER_CONFIG_DIRECTORY = resolve(ROOT, 'tmp/schema-test-docker-config');

function assertTrustedDirectory(path, allowRoot = false) {
  const info = lstatSync(path);
  const uid = process.geteuid();

  if (
    !info.isDirectory() ||
    info.isSymbolicLink() ||
    (info.uid !== uid && !(allowRoot && info.uid === 0)) ||
    (info.mode & 0o022) !== 0
  ) {
    throw new Error('Untrusted Docker configuration parent');
  }

  return info;
}

function assertTrustedAncestors(path) {
  const ancestors = [];
  let current = resolve(path);

  while (true) {
    ancestors.push(current);

    const parent = dirname(current);

    if (parent === current) {
      break;
    }

    current = parent;
  }

  for (const ancestor of ancestors.reverse()) {
    assertTrustedDirectory(ancestor, true);
  }
}

function assertPrivateDirectory(path) {
  const info = assertTrustedDirectory(path);

  if ((info.mode & 0o7777) !== 0o700) {
    throw new Error('Docker configuration directory must be private');
  }
}

export function assertSchemaTestDockerConfigDirectory() {
  try {
    assertTrustedAncestors(resolve(ROOT));
    assertTrustedDirectory(resolve(ROOT));
    assertPrivateDirectory(join(ROOT, 'tmp'));
    assertPrivateDirectory(SCHEMA_TEST_DOCKER_CONFIG_DIRECTORY);

    if (readdirSync(SCHEMA_TEST_DOCKER_CONFIG_DIRECTORY).length !== 0) {
      throw new Error('Docker configuration directory must be empty');
    }

    assertPrivateDirectory(SCHEMA_TEST_DOCKER_CONFIG_DIRECTORY);

    if (dirname(SCHEMA_TEST_DOCKER_CONFIG_DIRECTORY) !== resolve(ROOT, 'tmp')) {
      throw new Error('Unexpected Docker configuration location');
    }

    assertTrustedAncestors(resolve(ROOT));
    assertTrustedDirectory(resolve(ROOT));
    assertPrivateDirectory(join(ROOT, 'tmp'));
    assertPrivateDirectory(SCHEMA_TEST_DOCKER_CONFIG_DIRECTORY);

    return SCHEMA_TEST_DOCKER_CONFIG_DIRECTORY;
  } catch {
    throw new Error('Schema-test Docker configuration validation failed');
  }
}
