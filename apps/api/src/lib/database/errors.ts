export type DatabaseErrorCode =
  | 'DATABASE_UNAVAILABLE'
  | 'DATABASE_TIMEOUT'
  | 'DATABASE_CONFLICT'
  | 'DATABASE_CONSTRAINT_VIOLATION'
  | 'DATABASE_PERMISSION_DENIED'
  | 'DATABASE_IDENTITY_INVALID'
  | 'DATABASE_TRANSACTION_FAILED'
  | 'DATABASE_COMMIT_UNKNOWN'
  | 'DATABASE_CLOSED'
  | 'DATABASE_ERROR';

export class DatabaseError extends Error {
  constructor(
    public readonly code: DatabaseErrorCode,
    public readonly retryable = false,
  ) {
    super(code);

    this.name = 'DatabaseError';
  }
}

export function getDatabaseErrorCode(error: unknown): string | undefined {
  if (
    typeof error !== 'object' ||
    error === null ||
    !('code' in error) ||
    typeof error.code !== 'string'
  ) {
    return undefined;
  }

  return error.code;
}

export function normalizeDatabaseError(error: unknown): DatabaseError {
  if (error instanceof DatabaseError) {
    return error;
  }

  const code = getDatabaseErrorCode(error);

  if (
    code?.startsWith('08') ||
    code === '57P01' ||
    code === '57P02' ||
    code === '57P03' ||
    code === '53300' ||
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN'
  ) {
    return new DatabaseError('DATABASE_UNAVAILABLE');
  }

  if (
    code === '57014' ||
    code === '55P03' ||
    code === '25P03' ||
    code === '57P05' ||
    code === 'ETIMEDOUT'
  ) {
    return new DatabaseError('DATABASE_TIMEOUT');
  }

  if (code === '40001' || code === '40P01') {
    return new DatabaseError('DATABASE_CONFLICT', true);
  }

  if (code?.startsWith('23')) {
    return new DatabaseError('DATABASE_CONSTRAINT_VIOLATION');
  }

  if (code === '42501' || code === '28P01' || code === '28000') {
    return new DatabaseError('DATABASE_PERMISSION_DENIED');
  }

  return new DatabaseError('DATABASE_ERROR');
}

// pg-pool 3.14.0 emits these timeout errors without error codes.
// Keep matching restricted to known driver messages.
const POOL_TIMEOUT_MESSAGES = new Set([
  'timeout exceeded when trying to connect',
  'Connection terminated due to connection timeout',
]);

export function normalizePoolError(error: unknown): DatabaseError {
  const normalized = normalizeDatabaseError(error);

  if (
    normalized.code === 'DATABASE_ERROR' &&
    error instanceof Error &&
    getDatabaseErrorCode(error) === undefined &&
    POOL_TIMEOUT_MESSAGES.has(error.message)
  ) {
    return new DatabaseError('DATABASE_TIMEOUT');
  }

  return normalized;
}
