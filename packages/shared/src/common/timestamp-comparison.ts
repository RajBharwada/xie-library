import { UtcTimestampSchema } from './dates.js';

/**
 * Compares validated UTC timestamps without losing fractional-second precision.
 *
 * Returns:
 * - -1 when left precedes right
 * -  0 when both represent the same instant
 * -  1 when left follows right
 * - null when either timestamp is invalid
 */
export function compareUtcTimestamps(left: unknown, right: unknown): -1 | 0 | 1 | null {
  const parsedLeft = UtcTimestampSchema.safeParse(left);
  const parsedRight = UtcTimestampSchema.safeParse(right);

  if (!parsedLeft.success || !parsedRight.success) {
    return null;
  }

  const leftTimestamp = parsedLeft.data;
  const rightTimestamp = parsedRight.data;

  const leftWholeSeconds = leftTimestamp.slice(0, 19);
  const rightWholeSeconds = rightTimestamp.slice(0, 19);

  if (leftWholeSeconds < rightWholeSeconds) {
    return -1;
  }

  if (leftWholeSeconds > rightWholeSeconds) {
    return 1;
  }

  const leftFraction = leftTimestamp.slice(19, -1).replace(/^\./, '');
  const rightFraction = rightTimestamp.slice(19, -1).replace(/^\./, '');

  const precision = Math.max(leftFraction.length, rightFraction.length);

  const normalizedLeft = leftFraction.padEnd(precision, '0');
  const normalizedRight = rightFraction.padEnd(precision, '0');

  if (normalizedLeft < normalizedRight) {
    return -1;
  }

  if (normalizedLeft > normalizedRight) {
    return 1;
  }

  return 0;
}
