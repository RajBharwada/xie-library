import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';

function identity(stat) {
  return [
    stat.dev,
    stat.ino,
    stat.uid,
    stat.gid,
    stat.mode,
    stat.nlink,
    stat.size,
    stat.mtimeNs,
    stat.ctimeNs,
  ];
}

function validateMetadata(stat) {
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.uid !== BigInt(process.geteuid()) ||
    (stat.mode & 0o7777n) !== 0o600n ||
    stat.nlink !== 1n
  ) {
    throw new Error('Invalid schema-test private file');
  }
}

function sameIdentity(left, right) {
  const a = identity(left);
  const b = identity(right);

  return a.every((value, index) => value === b[index]);
}

function accessPrivateFile(file, readContent) {
  let descriptor;

  try {
    if (typeof file !== 'string' || file.length === 0 || file.includes('\0')) {
      throw new Error('Invalid path');
    }

    const before = lstatSync(file, { bigint: true });

    validateMetadata(before);

    descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);

    const opened = fstatSync(descriptor, { bigint: true });
    const after = lstatSync(file, { bigint: true });

    validateMetadata(opened);
    validateMetadata(after);

    if (!sameIdentity(before, opened) || !sameIdentity(opened, after)) {
      throw new Error('Private file identity changed');
    }

    if (!readContent) {
      return;
    }

    const maximumSize = 65_536;

    if (opened.size < 1n || opened.size > BigInt(maximumSize)) {
      throw new Error('Invalid private file size');
    }

    const buffer = Buffer.alloc(maximumSize + 1);
    let length = 0;

    while (length < buffer.length) {
      const count = readSync(descriptor, buffer, length, buffer.length - length, null);

      if (count === 0) {
        break;
      }

      length += count;
    }

    const finalDescriptor = fstatSync(descriptor, { bigint: true });
    const finalPath = lstatSync(file, { bigint: true });

    validateMetadata(finalDescriptor);
    validateMetadata(finalPath);

    if (
      length > maximumSize ||
      BigInt(length) !== opened.size ||
      !sameIdentity(opened, finalDescriptor) ||
      !sameIdentity(finalDescriptor, finalPath)
    ) {
      throw new Error('Private file changed during reading');
    }

    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length));
  } catch {
    throw new Error('Schema-test private file validation failed');
  } finally {
    if (descriptor !== undefined) {
      closeSync(descriptor);
    }
  }
}

export function validateSchemaTestPrivateFile(file) {
  accessPrivateFile(file, false);
}

export function readSchemaTestPrivateFile(file) {
  return accessPrivateFile(file, true);
}
