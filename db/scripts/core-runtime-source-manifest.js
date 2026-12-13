import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));

const fixedInputs = [
  '.dockerignore',
  '.npmrc',
  'package.json',
  'package-lock.json',
  'tsconfig.base.json',
  'apps/api/package.json',
  'apps/api/tsconfig.json',
  'apps/web/package.json',
  'packages/shared/package.json',
  'packages/shared/tsconfig.json',
  'deploy/docker/api.Dockerfile',
];

const sourceDirectories = ['apps/api/src', 'packages/shared/src'];

function validatePath(root, path) {
  const absolute = resolve(root, path);

  assert(absolute.startsWith(`${root}${sep}`), 'Runtime source path escapes repository');

  assert.equal(realpathSync(absolute), absolute, `Unexpected symbolic link: ${path}`);

  return absolute;
}

function collectDirectory(root, directory) {
  const absolute = validatePath(root, directory);

  assert(lstatSync(absolute).isDirectory());

  const files = [];

  for (const name of readdirSync(absolute).sort()) {
    const path = join(absolute, name);
    const entry = lstatSync(path);

    assert(!entry.isSymbolicLink(), `Symbolic link rejected: ${name}`);

    const local = relative(root, path);

    assert(
      !name.startsWith('.env') && !/\.(pem|key|p12|pfx)$/i.test(name),
      `Private runtime input rejected: ${local}`,
    );

    if (entry.isDirectory()) {
      files.push(...collectDirectory(root, local));
    } else {
      assert(entry.isFile(), `Unsupported runtime input: ${local}`);
      files.push(local);
    }
  }

  return files;
}

export function createCoreRuntimeSourceManifest(root = repositoryRoot) {
  root = realpathSync(root);

  const paths = [
    ...fixedInputs,
    ...sourceDirectories.flatMap((directory) => collectDirectory(root, directory)),
  ].sort();

  assert.equal(new Set(paths).size, paths.length);

  const files = paths.map((path) => {
    const absolute = validatePath(root, path);

    assert(lstatSync(absolute).isFile());

    const content = readFileSync(absolute);

    return {
      path: path.split(sep).join('/'),
      bytes: content.length,
      sha256: createHash('sha256').update(content).digest('hex'),
    };
  });

  const digest = createHash('sha256').update(JSON.stringify(files)).digest('hex');

  return {
    version: 1,
    algorithm: 'sha256',
    digest,
    files,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert(process.argv.length <= 3, 'Unexpected manifest arguments');

  const manifest = createCoreRuntimeSourceManifest(process.argv[2] ?? repositoryRoot);

  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
}
