import { loadAuthPolicy } from '../config/auth-policy.js';
import { loadSecurityEnv } from '../config/security-env.js';
import { loadMailConfig } from '../config/mail-env.js';

import type { Env } from '../config/env.js';
import type { RuntimeAppDependencies } from '../runtime-app.js';

import { SmtpMailer } from '../lib/mail/smtp-mailer.js';

import { AUTH_CONFIG } from './constants.js';
import { createRuntimeAuthenticationFactory } from './runtime-authentication.js';

export interface StartupAuthentication {
  readonly dependencies: RuntimeAppDependencies;
  close(): void;
}

export function configureStartupAuthentication(
  env: Env,
  source: NodeJS.ProcessEnv = process.env,
): StartupAuthentication {
  const enabled = source.STAFF_AUTH_ENABLED ?? 'false';

  if (enabled !== 'true' && enabled !== 'false') {
    throw new Error('Invalid STAFF_AUTH_ENABLED configuration');
  }

  if (enabled === 'false') {
    return {
      dependencies: {},
      close() {},
    };
  }

  if (env.NODE_ENV === 'production' && new URL(env.APP_ORIGIN).protocol !== 'https:') {
    throw new Error('Production staff authentication requires HTTPS');
  }

  const policy = loadAuthPolicy(source);
  const security = loadSecurityEnv(source);
  const mailConfig = loadMailConfig(source);

  const mailer = new SmtpMailer(mailConfig);

  let closed = false;

  return {
    dependencies: {
      authenticationFactory: createRuntimeAuthenticationFactory({
        policy,
        security,
        mailer,
        cooldownMs: AUTH_CONFIG.OTP.RESEND_COOLDOWN_MS,
      }),
    },

    close() {
      if (!closed) {
        closed = true;
        mailer.close();
      }
    },
  };
}
