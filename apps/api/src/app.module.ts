import { Module, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Redis } from 'ioredis';
import { RedisThrottlerStorage } from './common/redis-throttler.storage.js';
import { redisTlsOptions, type AtlasConfig } from '@atlas365/configuration';
import { AiAdminController } from './ai/ai-admin.controller.js';
import { AiModelsService } from './ai/ai-models.service.js';
import { AiProvidersService } from './ai/ai-providers.service.js';
import { ProviderRegistry } from './ai/provider-registry.service.js';
import { AuditService } from './audit/audit.service.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard, ENTRA_VERIFIER } from './auth/auth.guard.js';
import { EntraTokenVerifier } from './auth/entra-token-verifier.js';
import { UsersService } from './auth/users.service.js';
import { CHAT_ROUTE, ChatController } from './chat/chat.controller.js';
import { ChatService } from './chat/chat.service.js';
import { ResearchSourcesService } from './chat/research-sources.service.js';
import { CoreModule, type CoreModuleOptions } from './common/core.module.js';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import { ATLAS_CONFIG } from './common/tokens.js';
import { ConversationsController } from './conversations/conversations.controller.js';
import { ConversationsService } from './conversations/conversations.service.js';
import { ComplianceController } from './compliance/compliance.controller.js';
import { ComplianceService } from './compliance/compliance.service.js';
import { HealthController } from './health/health.controller.js';
import {
  IntelligenceController,
  NotificationsController,
} from './intelligence/intelligence.controller.js';
import { IntelligenceService } from './intelligence/intelligence.service.js';
import { DocumentsService } from './knowledge/documents.service.js';
import { KnowledgeController } from './knowledge/knowledge.controller.js';
import { KnowledgeRuntime } from './knowledge/knowledge-runtime.service.js';
import { KnowledgeSourcesService } from './knowledge/knowledge-sources.service.js';
import { McpServersController } from './mcp/mcp-servers.controller.js';
import { McpServersService } from './mcp/mcp-servers.service.js';
import {
  AssistantOptionsController,
  AssistantProfilesAdminController,
} from './profiles/profiles.controller.js';
import { AssistantProfilesService } from './profiles/assistant-profiles.service.js';
import { ResearchRunsController } from './research/research-runs.controller.js';
import { AdminController } from './settings/admin.controller.js';
import { AppSettingsService } from './settings/app-settings.service.js';

export interface AppModuleOptions extends CoreModuleOptions {
  /** Test hook: replaces the Entra token verifier (e.g. with locally generated signing keys). */
  entraVerifier?: EntraTokenVerifier;
}

@Module({})
export class AppModule {
  static forRoot(options: AppModuleOptions): DynamicModule {
    const config: AtlasConfig = options.config;
    return {
      module: AppModule,
      imports: [
        CoreModule.forRoot(options),
        ThrottlerModule.forRoot({
          throttlers: [
            { name: 'default', ttl: 60_000, limit: config.rateLimit.perMinute },
            {
              name: 'chat',
              ttl: 60_000,
              limit: config.rateLimit.chatPerMinute,
              skipIf: (ctx) => Reflect.getMetadata(CHAT_ROUTE, ctx.getHandler()) !== true,
            },
          ],
          // With Redis, limits are shared across API replicas; otherwise they are per process.
          ...(config.redisUrl
            ? {
                storage: new RedisThrottlerStorage(
                  new Redis(config.redisUrl, {
                    lazyConnect: true,
                    maxRetriesPerRequest: 2,
                    ...redisTlsOptions(config.redisTlsCa),
                  }),
                ),
              }
            : {}),
          // Authenticated users are tracked by user id, anonymous requests by client IP.
          getTracker: (req) =>
            (req['user'] as { id?: string } | undefined)?.id ?? (req['ip'] as string) ?? 'unknown',
        }),
      ],
      controllers: [
        HealthController,
        AuthController,
        ConversationsController,
        ChatController,
        ResearchRunsController,
        AssistantOptionsController,
        AssistantProfilesAdminController,
        AiAdminController,
        McpServersController,
        AdminController,
        KnowledgeController,
        ComplianceController,
        IntelligenceController,
        NotificationsController,
      ],
      providers: [
        {
          provide: ENTRA_VERIFIER,
          inject: [ATLAS_CONFIG],
          useFactory: (cfg: AtlasConfig) =>
            options.entraVerifier ??
            (cfg.auth.mode === 'entra'
              ? new EntraTokenVerifier({
                  tenantId: cfg.auth.tenantId,
                  audience: cfg.auth.audience,
                  requiredScope: cfg.auth.apiScope,
                })
              : null),
        },
        // Guard order matters: authenticate first so rate limits are tracked per user.
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
        AuditService,
        UsersService,
        AppSettingsService,
        AiProvidersService,
        AiModelsService,
        ProviderRegistry,
        AssistantProfilesService,
        McpServersService,
        ConversationsService,
        ResearchSourcesService,
        ChatService,
        KnowledgeRuntime,
        KnowledgeSourcesService,
        DocumentsService,
        ComplianceService,
        IntelligenceService,
      ],
    };
  }
}
