import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AtlasConfig } from '@atlas365/configuration';
import {
  authConfigSchema,
  currentUserSchema,
  type AuthConfig,
  type CurrentUser,
} from '@atlas365/shared-types';
import type { AuthenticatedUser } from '../common/request-context.js';
import { ATLAS_CONFIG } from '../common/tokens.js';
import { CurrentUser as User, Public, RequirePermissions } from './decorators.js';

@ApiTags('auth')
@Controller()
export class AuthController {
  constructor(@Inject(ATLAS_CONFIG) private readonly config: AtlasConfig) {}

  /** Public client configuration needed to start sign-in. Contains no secrets. */
  @Public()
  @Get('auth/config')
  @ApiOkResponse({ standardSchema: authConfigSchema })
  authConfig(): AuthConfig {
    const auth = this.config.auth;
    return auth.mode === 'entra'
      ? {
          mode: 'entra',
          tenantId: auth.tenantId,
          spaClientId: auth.spaClientId ?? null,
          apiScope: auth.apiScope ?? null,
        }
      : { mode: 'development', tenantId: null, spaClientId: null, apiScope: null };
  }

  @Get('me')
  @RequirePermissions('assistant:use')
  @ApiOkResponse({ standardSchema: currentUserSchema })
  me(@User() user: AuthenticatedUser): CurrentUser {
    return {
      id: user.id,
      displayName: user.displayName,
      email: user.email,
      roles: user.roles,
      permissions: [...user.permissions],
      authMode: user.authMode,
    };
  }
}
