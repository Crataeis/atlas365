import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { APP_ROLES, type AppRole } from '@atlas365/shared-types';

export interface EntraVerifierOptions {
  tenantId: string;
  /** Accepted audience(s), e.g. `api://<client-id>` and/or `<client-id>`. */
  audience: string;
  /** Required delegated scope (full URI or short name); optional. */
  requiredScope?: string | undefined;
  /** Key resolver; defaults to the tenant's JWKS endpoint. Injected in tests. */
  keyResolver?: JWTVerifyGetKey;
}

export interface EntraIdentity {
  tenantId: string;
  objectId: string;
  displayName: string;
  email: string | null;
  roles: AppRole[];
}

export class TokenValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenValidationError';
  }
}

/**
 * Validates Microsoft Entra ID access tokens issued to the Atlas365 API (OIDC / OAuth 2.0):
 * signature (tenant JWKS), issuer (v1 and v2 formats for the configured tenant), audience,
 * expiry/not-before, tenant id, and that the token represents a signed-in user (delegated scope),
 * not an application-only token. Application roles come from the `roles` claim.
 */
export class EntraTokenVerifier {
  private readonly keys: JWTVerifyGetKey;
  private readonly issuers: string[];
  private readonly audiences: string[];

  constructor(private readonly options: EntraVerifierOptions) {
    this.keys =
      options.keyResolver ??
      createRemoteJWKSet(
        new URL(`https://login.microsoftonline.com/${options.tenantId}/discovery/v2.0/keys`),
        {
          cooldownDuration: 30_000,
          cacheMaxAge: 6 * 60 * 60_000,
        },
      );
    this.issuers = [
      `https://login.microsoftonline.com/${options.tenantId}/v2.0`,
      `https://sts.windows.net/${options.tenantId}/`,
    ];
    const aud = options.audience;
    this.audiences = aud.startsWith('api://')
      ? [aud, aud.slice('api://'.length)]
      : [aud, `api://${aud}`];
  }

  async verify(token: string): Promise<EntraIdentity> {
    let payload;
    try {
      ({ payload } = await jwtVerify(token, this.keys, {
        issuer: this.issuers,
        audience: this.audiences,
        algorithms: ['RS256'],
        clockTolerance: 60,
      }));
    } catch (error) {
      if (error instanceof joseErrors.JWTExpired) throw new TokenValidationError('Token expired');
      throw new TokenValidationError('Invalid token');
    }
    const tid = payload['tid'];
    const oid = payload['oid'];
    if (tid !== this.options.tenantId)
      throw new TokenValidationError('Token issued for another tenant');
    if (typeof oid !== 'string' || !oid) throw new TokenValidationError('Token has no object id');
    const scp = typeof payload['scp'] === 'string' ? payload['scp'].split(' ') : [];
    if (payload['idtyp'] === 'app' || scp.length === 0) {
      throw new TokenValidationError(
        'Application-only tokens are not accepted; a signed-in user is required',
      );
    }
    if (this.options.requiredScope) {
      const short = this.options.requiredScope.split('/').pop()!;
      if (!scp.includes(short)) throw new TokenValidationError('Token lacks the required scope');
    }
    const rawRoles = Array.isArray(payload['roles']) ? (payload['roles'] as unknown[]) : [];
    const roles = rawRoles.filter(
      (r): r is AppRole => typeof r === 'string' && (APP_ROLES as readonly string[]).includes(r),
    );
    const name = typeof payload['name'] === 'string' ? payload['name'] : 'Unknown user';
    const email =
      typeof payload['preferred_username'] === 'string'
        ? payload['preferred_username']
        : typeof payload['upn'] === 'string'
          ? payload['upn']
          : null;
    return { tenantId: tid, objectId: oid, displayName: name, email, roles };
  }
}
