import type { AuthenticationCompletionService } from '../services/authentication-completion.service.js';

import type { StaffAuthenticationService } from '../services/staff-authentication.service.js';

export interface AuthenticationEndpointDependencies {
  readonly completion: Pick<
    AuthenticationCompletionService,
    'verifyCode' | 'verifyTotp' | 'cancelChallenge' | 'revokeBrowser'
  >;

  readonly sessions: Pick<StaffAuthenticationService, 'authenticate' | 'logout'>;

  readonly secureCookies: boolean;
}
