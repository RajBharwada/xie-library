export const AUTH_CONFIG = {
  OTP: {
    DIGITS: 6,
    TTL_MS: 10 * 60 * 1000,
    MAX_ATTEMPTS: 5,
  },

  SESSION: {
    TOKEN_BYTES: 32,
    IDLE_TIMEOUT_MS: 30 * 60 * 1000,
    ABSOLUTE_TIMEOUT_MS: 12 * 60 * 60 * 1000,
    COOKIE_NAME: 'xie_session',
  },

  TOTP: {
    DIGITS: 6,
    PERIOD_SECONDS: 30,
    WINDOW: 1,
    CHALLENGE_TTL_MS: 5 * 60 * 1000,
    MAX_ATTEMPTS: 5,
    CHALLENGE_COOKIE_NAME: 'xie_totp_challenge',
  },

  KIOSK: {
    TOKEN_BYTES: 32,
    TOKEN_HEADER: 'x-kiosk-token',
  },

  CRYPTO: {
    HASH_ALGORITHM: 'sha256',
    ENCRYPTION_ALGORITHM: 'aes-256-gcm',
    ENCRYPTION_KEY_BYTES: 32,
    IV_BYTES: 12,
    AUTH_TAG_BYTES: 16,
  },
} as const;
