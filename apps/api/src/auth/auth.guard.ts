import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AtlasConfig } from '@atlas365/configuration';
import { permissionsForRoles, type AppRole, type Permission } from '@atlas365/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { RequestContext, type AuthenticatedUser } from '../common/request-context.js';
import { ATLAS_CONFIG, LOGGER } from '../common/tokens.js';
import { IS_PUBLIC, REQUIRED_PERMISSIONS } from './decorators.js';
import { EntraTokenVerifier, TokenValidationError } from './entra-token-verifier.js';
import { UsersService } from './users.service.js';

export const ENTRA_VERIFIER = Symbol('ENTRA_VERIFIER');

/**
 * Global authentication and authorisation guard. Every route is protected unless marked
 * @Public(); every protected route must declare @RequirePermissions (deny by default).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(ATLAS_CONFIG) private readonly config: AtlasConfig,
    @Inject(ENTRA_VERIFIER) private readonly verifier: EntraTokenVerifier | null,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(
      REQUIRED_PERMISSIONS,
      targets,
    );
    const req = context.switchToHttp().getRequest<Request>();

    const user = await this.authenticate(req);
    req.user = user;
    const ctx = RequestContext.get();
    if (ctx) ctx.user = user;

    if (!required) {
      // Deny by default: a protected route without declared permissions is a programming error.
      this.logger.error({ path: req.path }, 'Route has no permission declaration');
      throw new ForbiddenException('Access denied');
    }
    const missing = required.filter((p) => !user.permissions.has(p));
    if (missing.length > 0) {
      await this.audit.record({
        action: 'authorization.denied',
        outcome: 'denied',
        details: { method: req.method, path: req.route?.path ?? req.path, missing },
      });
      throw new ForbiddenException('You do not have permission to perform this action');
    }
    return true;
  }

  private async authenticate(req: Request): Promise<AuthenticatedUser> {
    const auth = this.config.auth;
    if (auth.mode === 'development') {
      // Development identity. Configuration validation makes this impossible in production.
      const roles = auth.roles as AppRole[];
      const id = await this.users.resolve({
        authProvider: 'development',
        tenantId: '',
        subject: `dev:${auth.userEmail}`,
        displayName: auth.userName,
        email: auth.userEmail,
        roles,
      });
      return {
        id,
        displayName: auth.userName,
        email: auth.userEmail,
        roles,
        permissions: new Set(permissionsForRoles(roles)),
        authMode: 'development',
      };
    }

    const header = req.header('authorization');
    const match = header ? /^Bearer\s+([A-Za-z0-9._-]+)$/.exec(header) : null;
    if (!match?.[1] || !this.verifier) throw new UnauthorizedException('Authentication required');
    try {
      const identity = await this.verifier.verify(match[1]);
      if (identity.roles.length === 0) {
        await this.audit.record({
          action: 'authentication.no_role',
          outcome: 'denied',
          actor: null,
          details: { objectId: identity.objectId },
        });
        throw new ForbiddenException('No Atlas365 application role is assigned to your account');
      }
      const id = await this.users.resolve({
        authProvider: 'entra',
        tenantId: identity.tenantId,
        subject: identity.objectId,
        displayName: identity.displayName,
        email: identity.email,
        roles: identity.roles,
      });
      return {
        id,
        displayName: identity.displayName,
        email: identity.email,
        roles: identity.roles,
        permissions: new Set(permissionsForRoles(identity.roles)),
        authMode: 'entra',
      };
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      if (error instanceof TokenValidationError) throw new UnauthorizedException(error.message);
      throw error;
    }
  }
}
