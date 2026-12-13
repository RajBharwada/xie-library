export function createMutationLifecycle({ signalSource = process, report = () => {} } = {}) {
  let state = 'created';
  let interruption;
  let restoration;
  let executionStarted = false;

  const handlers = new Map();

  function recordSignal(signal) {
    if (interruption === undefined) {
      interruption = signal;
    }
  }

  function checkInterrupted() {
    if (interruption !== undefined && state !== 'restoring') {
      throw new Error('Schema-test mutation interrupted');
    }
  }

  function requireRunning() {
    if (state !== 'running') {
      throw new Error('Invalid schema-test mutation lifecycle state');
    }
  }

  function armRestoration(action) {
    requireRunning();
    checkInterrupted();

    if (typeof action !== 'function' || restoration !== undefined) {
      throw new Error('Invalid schema-test restoration registration');
    }

    restoration = action;
  }

  async function restore() {
    requireRunning();

    if (restoration === undefined) {
      return;
    }

    state = 'restoring';

    try {
      await restoration();
      restoration = undefined;
    } finally {
      state = 'running';
    }
  }

  async function run(action) {
    if (executionStarted || typeof action !== 'function') {
      throw new Error('Invalid schema-test lifecycle execution');
    }

    executionStarted = true;
    state = 'running';

    let failed = false;
    let restorationFailed = false;
    let result;

    try {
      for (const signal of ['SIGINT', 'SIGTERM']) {
        const handler = () => recordSignal(signal);

        signalSource.on(signal, handler);
        handlers.set(signal, handler);
      }

      checkInterrupted();
      result = await action();
      checkInterrupted();
    } catch {
      failed = true;
    } finally {
      try {
        if (restoration !== undefined) {
          await restore();
          report('PASS: Emergency mutation restoration');
        }
      } catch {
        restorationFailed = true;
      } finally {
        for (const [signal, handler] of handlers) {
          signalSource.removeListener(signal, handler);
        }

        handlers.clear();
        state = 'closed';
      }
    }

    if (restorationFailed) {
      throw new Error('CRITICAL: Schema-test mutation not restored');
    }

    if (interruption !== undefined) {
      throw new Error('Schema-test mutation interrupted');
    }

    if (failed) {
      throw new Error('Schema-test mutation execution failed');
    }

    return result;
  }

  return Object.freeze({
    run,
    armRestoration,
    restore,
    checkInterrupted,
    getState: () => state,
    getInterruption: () => interruption,
    hasPendingRestoration: () => restoration !== undefined,
  });
}
