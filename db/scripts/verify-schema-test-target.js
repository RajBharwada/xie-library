import { executeSchemaTestDocker } from './schema-test-runtime-docker.js';
import { verifyRuntimeTarget } from './schema-test-runtime-target.js';

try {
  if (process.argv.length !== 2) {
    throw new Error();
  }

  verifyRuntimeTarget((args, pinnedContainerId) => ({
    status: 0,
    stdout: executeSchemaTestDocker({
      operation: 'runtime',
      args,
      pinnedContainerId,
    }),
  }));

  console.log('ISOLATED_SCHEMA_TEST_TARGET_VERIFIED');
} catch {
  console.error('Isolated schema-test target verification failed');
  process.exitCode = 1;
}
