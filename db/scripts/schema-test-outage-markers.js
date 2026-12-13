import { StringDecoder } from 'node:string_decoder';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

const MARKERS = Object.freeze(['OUTAGE_READY', 'OUTAGE_CONFIRMED', 'OUTAGE_TEST_COMPLETED']);

export function createOutageMarkerCoordinator() {
  const decoder = new StringDecoder('utf8');

  let pending = '';
  let next = 0;
  let finished = false;
  let failed = false;
  let outputBytes = 0;

  function reject() {
    failed = true;
    throw new Error('Invalid outage marker sequence');
  }

  function consume(line) {
    const marker = line.endsWith('\r') ? line.slice(0, -1) : line;

    if (!MARKERS.includes(marker)) {
      return;
    }

    if (marker !== MARKERS[next]) {
      reject();
    }

    next += 1;
  }

  function consumeText(text) {
    pending += text;

    let newline;

    while ((newline = pending.indexOf('\n')) !== -1) {
      const line = pending.slice(0, newline);

      pending = pending.slice(newline + 1);

      consume(line);
    }

    if (pending.length > 16384) {
      reject();
    }
  }

  function push(chunk) {
    if (finished || failed || !Buffer.isBuffer(chunk)) {
      reject();
    }

    outputBytes += chunk.length;

    if (outputBytes > 1024 * 1024) {
      reject();
    }

    consumeText(decoder.write(chunk));
  }

  function finish(success) {
    if (finished) {
      reject();
    }

    finished = true;

    if (!success) {
      failed = true;
      return;
    }

    consumeText(decoder.end());

    if (pending !== '' || next !== MARKERS.length) {
      reject();
    }
  }

  async function waitFor(marker, timeoutMs, checkInterrupted = () => {}) {
    const index = MARKERS.indexOf(marker);

    if (
      index === -1 ||
      !Number.isFinite(timeoutMs) ||
      timeoutMs <= 0 ||
      typeof checkInterrupted !== 'function'
    ) {
      reject();
    }

    const deadline = performance.now() + timeoutMs;

    while (true) {
      checkInterrupted();

      if (failed) {
        throw new Error('Outage runtime execution failed');
      }

      if (next > index) {
        return;
      }

      if (finished || performance.now() >= deadline) {
        throw new Error('Outage marker not received');
      }

      await delay(25);
    }
  }

  return Object.freeze({
    push,
    finish,
    waitFor,
    isComplete: () => finished && !failed && next === MARKERS.length,
  });
}
