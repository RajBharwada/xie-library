import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';

import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  prepareCoreBuildContext,
  assertCoreImageProvenance,
} from '../../scripts/build-core-runtime-image.js';

import { createCoreRuntimeSourceManifest } from '../../scripts/core-runtime-source-manifest.js';

describe('Core runtime build context', () => {
  let temporary;
  let source;
  let context;
  let manifest;

  beforeEach(() => {
    temporary = mkdtempSync(join(tmpdir(), 'xie-core-builder-test-'));

    source = join(temporary, 'source');
    context = join(temporary, 'context');

    mkdirSync(source, { mode: 0o700 });
    mkdirSync(context, { mode: 0o700 });

    const paths = [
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
      'apps/api/src/server.ts',
      'packages/shared/src/index.ts',
    ];

    for (const path of paths) {
      const destination = join(source, path);

      mkdirSync(destination.slice(0, destination.lastIndexOf('/')), { recursive: true });

      writeFileSync(destination, `synthetic:${path}\n`);
    }

    manifest = createCoreRuntimeSourceManifest(source);
  });

  afterEach(() => {
    rmSync(temporary, {
      recursive: true,
      force: true,
    });
  });

  it('copies exactly the manifest inputs', () => {
    expect(prepareCoreBuildContext(source, context, manifest)).toBe(manifest.files.length);

    expect(createCoreRuntimeSourceManifest(context)).toEqual(manifest);
  });

  it('preserves exact source bytes', () => {
    prepareCoreBuildContext(source, context, manifest);

    expect(readFileSync(join(context, 'apps/api/src/server.ts'))).toEqual(
      readFileSync(join(source, 'apps/api/src/server.ts')),
    );
  });

  it('excludes unrelated environment files', () => {
    writeFileSync(join(source, '.env.schema-test'), 'synthetic-not-a-real-secret');

    prepareCoreBuildContext(source, context, manifest);

    expect(() => readFileSync(join(context, '.env.schema-test'))).toThrow();
  });

  it('rejects changed runtime inputs', () => {
    writeFileSync(join(source, 'apps/api/src/server.ts'), 'changed');

    expect(() => prepareCoreBuildContext(source, context, manifest)).toThrow();
  });

  it('rejects nonempty build contexts', () => {
    writeFileSync(join(context, 'unexpected.txt'), 'unexpected');

    expect(() => prepareCoreBuildContext(source, context, manifest)).toThrow();
  });

  it('rejects symbolic links in runtime inputs', () => {
    symlinkSync(join(source, 'package.json'), join(source, 'apps/api/src/linked.json'));

    expect(() => prepareCoreBuildContext(source, context, manifest)).toThrow();
  });

  it('rejects private files inside runtime sources', () => {
    writeFileSync(join(source, 'apps/api/src/.env'), 'synthetic');

    expect(() => prepareCoreBuildContext(source, context, manifest)).toThrow();
  });

  it('rejects manipulated manifest paths', () => {
    const manipulated = structuredClone(manifest);

    manipulated.files[0].path = '../outside.txt';

    expect(() => prepareCoreBuildContext(source, context, manipulated)).toThrow();
  });

  it('rejects manipulated source hashes', () => {
    const manipulated = structuredClone(manifest);

    manipulated.files[0].sha256 = '0'.repeat(64);

    expect(() => prepareCoreBuildContext(source, context, manipulated)).toThrow();
  });
});

describe('Core runtime image provenance', () => {
  const manifest = {
    version: 1,
    digest: 'a'.repeat(64),
  };

  function validImage() {
    return {
      Id: `sha256:${'b'.repeat(64)}`,
      Config: {
        User: 'node',
        Labels: {
          'org.xie.library.core.source-sha256': manifest.digest,
          'org.xie.library.core.manifest-version': '1',
        },
      },
    };
  }

  it('accepts matching provenance', () => {
    expect(() => assertCoreImageProvenance(validImage(), manifest)).not.toThrow();
  });

  it('rejects stale source digests', () => {
    const image = validImage();

    image.Config.Labels['org.xie.library.core.source-sha256'] = 'c'.repeat(64);

    expect(() => assertCoreImageProvenance(image, manifest)).toThrow(
      'Runtime source digest mismatch',
    );
  });

  it('rejects missing source labels', () => {
    const image = validImage();

    delete image.Config.Labels['org.xie.library.core.source-sha256'];

    expect(() => assertCoreImageProvenance(image, manifest)).toThrow();
  });

  it('rejects missing manifest versions', () => {
    const image = validImage();

    delete image.Config.Labels['org.xie.library.core.manifest-version'];

    expect(() => assertCoreImageProvenance(image, manifest)).toThrow(
      'Runtime manifest version mismatch',
    );
  });

  it('rejects unsupported manifest versions', () => {
    const image = validImage();

    image.Config.Labels['org.xie.library.core.manifest-version'] = '2';

    expect(() => assertCoreImageProvenance(image, manifest)).toThrow();
  });

  it('rejects invalid immutable image identifiers', () => {
    const image = validImage();

    image.Id = 'mutable:latest';

    expect(() => assertCoreImageProvenance(image, manifest)).toThrow();
  });

  it('rejects privileged runtime users', () => {
    const image = validImage();

    image.Config.User = 'root';

    expect(() => assertCoreImageProvenance(image, manifest)).toThrow(
      'Unexpected runtime image user',
    );
  });
});
