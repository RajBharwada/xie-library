import type { DatabaseQueryable } from '../../lib/database/query.js';

import { hashToken, isValidToken } from '../crypto/tokens.js';

import { PostgresSessionRepository } from '../repositories/postgres-session.repository.js';

export interface BrowserCredentials {
  readonly sessionToken?: string | null;
  readonly challengeToken?: string | null;
}

export async function revokeBrowserCredentials(
  transaction: DatabaseQueryable,
  credentials: BrowserCredentials,
  preserve: BrowserCredentials = {},
): Promise<void> {
  const challenge = credentials.challengeToken;

  if (
    typeof challenge === 'string' &&
    isValidToken(challenge) &&
    challenge !== preserve.challengeToken
  ) {
    await transaction.query(
      `UPDATE public.totp_challenges
       SET consumed_at = GREATEST(created_at, clock_timestamp())
       WHERE id_hash = $1
         AND consumed_at IS NULL`,
      [hashToken(challenge)],
    );
  }

  const session = credentials.sessionToken;

  if (typeof session === 'string' && isValidToken(session) && session !== preserve.sessionToken) {
    await new PostgresSessionRepository(transaction).deleteByHash(hashToken(session));
  }
}
