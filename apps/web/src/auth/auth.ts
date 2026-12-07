import type { AccountInfo, PublicClientApplication } from '@azure/msal-browser';
import type { AuthConfig } from '@atlas365/shared-types';
import { setAccessTokenProvider } from '../api/http';

/**
 * Authentication for the SPA.
 *
 * - `development`: the API authenticates every request as its configured development user,
 *   so no token is attached.
 * - `entra`: Microsoft Entra ID sign-in through MSAL (redirect flow). An access token for the
 *   API scope is acquired silently for every request, falling back to an interactive redirect.
 */

export type AuthInitResult = 'ready' | 'redirecting';

class RedirectingError extends Error {
  constructor() {
    super('Redirecting to Microsoft Entra ID sign-in…');
    this.name = 'RedirectingError';
  }
}

type MsalModule = typeof import('@azure/msal-browser');

let msalModule: MsalModule | null = null;
let msal: PublicClientApplication | null = null;
let apiScope: string | null = null;
let initPromise: Promise<AuthInitResult> | null = null;

/** Initialises authentication once (idempotent, safe under React StrictMode). */
export function initializeAuth(config: AuthConfig): Promise<AuthInitResult> {
  initPromise ??= doInitialize(config).catch((error: unknown) => {
    initPromise = null;
    throw error;
  });
  return initPromise;
}

async function doInitialize(config: AuthConfig): Promise<AuthInitResult> {
  if (config.mode === 'development') {
    setAccessTokenProvider(null);
    return 'ready';
  }
  if (!config.tenantId || !config.spaClientId || !config.apiScope) {
    throw new Error(
      'Microsoft Entra ID authentication is enabled, but the API did not provide a tenant ID, SPA client ID and API scope.',
    );
  }
  apiScope = config.apiScope;
  // MSAL is only downloaded when Entra ID authentication is enabled.
  msalModule = await import('@azure/msal-browser');
  const instance = new msalModule.PublicClientApplication({
    auth: {
      clientId: config.spaClientId,
      authority: `https://login.microsoftonline.com/${config.tenantId}`,
      redirectUri: window.location.origin,
      postLogoutRedirectUri: window.location.origin,
    },
    cache: { cacheLocation: 'sessionStorage' },
  });
  await instance.initialize();
  msal = instance;

  const result = await instance.handleRedirectPromise();
  if (result?.account) instance.setActiveAccount(result.account);
  if (!instance.getActiveAccount()) {
    const [first] = instance.getAllAccounts();
    if (first) instance.setActiveAccount(first);
  }
  if (!instance.getActiveAccount()) {
    await instance.loginRedirect({
      scopes: [config.apiScope],
      redirectStartPage: window.location.href,
    });
    return 'redirecting';
  }
  setAccessTokenProvider(acquireAccessToken);
  return 'ready';
}

async function acquireAccessToken(): Promise<string> {
  if (!msal || !apiScope) throw new Error('Authentication has not been initialised.');
  const account: AccountInfo | null = msal.getActiveAccount();
  if (!account) {
    await msal.loginRedirect({ scopes: [apiScope], redirectStartPage: window.location.href });
    throw new RedirectingError();
  }
  try {
    const result = await msal.acquireTokenSilent({ scopes: [apiScope], account });
    return result.accessToken;
  } catch (error) {
    if (msalModule && error instanceof msalModule.InteractionRequiredAuthError) {
      await msal.acquireTokenRedirect({
        scopes: [apiScope],
        account,
        redirectStartPage: window.location.href,
      });
      throw new RedirectingError();
    }
    throw error;
  }
}

export function canSignOut(): boolean {
  return msal !== null;
}

export async function signOut(): Promise<void> {
  if (!msal) return;
  const account = msal.getActiveAccount();
  await msal.logoutRedirect(account ? { account } : undefined);
}
