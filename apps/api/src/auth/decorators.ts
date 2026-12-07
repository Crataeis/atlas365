import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { Permission } from '@atlas365/shared-types';
import type { AuthenticatedUser } from '../common/request-context.js';

export const IS_PUBLIC = 'atlas:isPublic';
export const REQUIRED_PERMISSIONS = 'atlas:requiredPermissions';

/** Marks an endpoint as accessible without authentication (health, auth configuration). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Requires all listed permissions. Every non-public endpoint must declare its permissions. */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const req = ctx.switchToHttp().getRequest<Request>();
    if (!req.user) throw new Error('CurrentUser used on an unauthenticated route');
    return req.user;
  },
);
