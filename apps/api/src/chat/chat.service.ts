import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type { Response } from 'express';
import type { Logger } from 'pino';
import type { AtlasConfig } from '@atlas365/configuration';
import { ResearchError, ResearchOrchestrator, type ResearchOutcome } from '@atlas365/ai-core';
import type { ChatMessage } from '@atlas365/ai-providers';
import {
  and,
  asc,
  conversations,
  desc,
  eq,
  inArray,
  isNull,
  messageAttachments,
  messageCitations,
  messages,
  researchRuns,
  type DatabaseHandle,
} from '@atlas365/database';
import type { Citation, Message, SendMessageInput, StreamEvent } from '@atlas365/shared-types';
import type { Evidence } from '@atlas365/source-connectors';
import { AiModelsService } from '../ai/ai-models.service.js';
import { ProviderRegistry } from '../ai/provider-registry.service.js';
import { RequestContext, type AuthenticatedUser } from '../common/request-context.js';
import { ATLAS_CONFIG, DATABASE, LOGGER } from '../common/tokens.js';
import { ConversationsService, DEFAULT_TITLE } from '../conversations/conversations.service.js';
import { AssistantProfilesService } from '../profiles/assistant-profiles.service.js';
import { AppSettingsService } from '../settings/app-settings.service.js';
import { knowledgeAccess } from '../knowledge/access.js';
import { ResearchSourcesService } from './research-sources.service.js';

type MessageRow = typeof messages.$inferSelect;

/** Errors surfaced to users; provider internals are not exposed. */
const USER_ERROR: Record<string, string> = {
  ai_authentication:
    'The AI provider rejected the credentials. An administrator must check the provider configuration.',
  ai_rate_limited: 'The AI provider is rate limiting requests. Please try again shortly.',
  ai_content_filtered: 'The AI provider content filter blocked this request or response.',
  ai_bad_request:
    'The AI provider rejected the request. An administrator may need to check the model configuration.',
  ai_unavailable: 'The AI provider is currently unavailable.',
  ai_invalid_output: 'The AI provider returned an invalid response.',
};

interface PreparedRun {
  user: AuthenticatedUser;
  conversationId: string;
  userMessage: MessageRow;
  history: ChatMessage[];
  attachments: { fileName: string; content: string }[];
  profile: Awaited<ReturnType<AssistantProfilesService['requireEnabled']>>;
  resolved: NonNullable<Awaited<ReturnType<AiModelsService['resolveForChat']>>>;
}

/**
 * Runs the research pipeline for a chat message and streams progress to the client as SSE.
 * All validation happens before the stream starts so that configuration problems return normal
 * JSON errors. Results are persisted even if the client disconnects mid-stream.
 */
@Injectable()
export class ChatService implements OnApplicationBootstrap {
  private readonly busy = new Set<string>();
  private readonly orchestrator = new ResearchOrchestrator();

  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(ATLAS_CONFIG) private readonly config: AtlasConfig,
    private readonly conversations: ConversationsService,
    private readonly profiles: AssistantProfilesService,
    private readonly models: AiModelsService,
    private readonly registry: ProviderRegistry,
    private readonly settings: AppSettingsService,
    private readonly sources: ResearchSourcesService,
  ) {}

  /**
   * Answers that were still streaming when the process stopped can never complete. Mark them as
   * interrupted at startup so they are not shown as in progress forever.
   * (Single API instance assumption; with several replicas this moves to a lease-based check.)
   */
  async onApplicationBootstrap(): Promise<void> {
    const interrupted = await this.database.db
      .update(messages)
      .set({
        status: 'error',
        errorMessage: 'The answer was interrupted because the service restarted.',
      })
      .where(eq(messages.status, 'streaming'))
      .returning({ id: messages.id });
    await this.database.db
      .update(researchRuns)
      .set({ status: 'failed', error: 'Interrupted by service restart', finishedAt: new Date() })
      .where(eq(researchRuns.status, 'running'));
    if (interrupted.length > 0)
      this.logger.warn({ count: interrupted.length }, 'Marked interrupted answers as failed');
  }

  async sendMessage(
    user: AuthenticatedUser,
    conversationId: string,
    input: SendMessageInput,
    res: Response,
    clientGone: AbortSignal,
  ) {
    const conversation = await this.conversations.getOwned(user.id, conversationId);
    const profileKey = input.profileKey ?? conversation.profileKey;
    const modelId = input.modelId !== undefined ? input.modelId : conversation.modelId;
    const { profile, resolved } = await this.resolveProfileAndModel(profileKey, modelId);

    const attachmentIds = input.attachmentIds ?? [];
    const attachmentRows = attachmentIds.length
      ? await this.database.db
          .select()
          .from(messageAttachments)
          .where(
            and(
              inArray(messageAttachments.id, attachmentIds),
              eq(messageAttachments.ownerId, user.id),
              eq(messageAttachments.conversationId, conversationId),
              isNull(messageAttachments.messageId),
            ),
          )
      : [];
    if (attachmentRows.length !== attachmentIds.length)
      throw new BadRequestException('One or more attachments are invalid or already used');
    if (attachmentRows.length > 0 && !resolved.provider.allowAttachmentContent) {
      throw new ForbiddenException(
        `Sending attachment content to AI provider "${resolved.provider.name}" has not been authorised by an administrator.`,
      );
    }

    this.acquire(conversationId);
    try {
      const history = await this.history(conversationId, null);
      const userMessage = await this.database.db.transaction(async (tx) => {
        const [msg] = await tx
          .insert(messages)
          .values({
            conversationId,
            role: 'user',
            content: input.content,
            status: 'complete',
            profileKey,
            modelId: resolved.model.id,
          })
          .returning();
        if (attachmentRows.length) {
          await tx
            .update(messageAttachments)
            .set({ messageId: msg!.id })
            .where(inArray(messageAttachments.id, attachmentIds));
        }
        await tx
          .update(conversations)
          .set({
            updatedAt: new Date(),
            profileKey,
            modelId: resolved.model.id,
            ...(conversation.title === DEFAULT_TITLE
              ? { title: this.titleFrom(input.content) }
              : {}),
          })
          .where(eq(conversations.id, conversationId));
        return msg!;
      });
      await this.execute(
        {
          user,
          conversationId,
          userMessage,
          history,
          attachments: attachmentRows.map((a) => ({ fileName: a.fileName, content: a.content })),
          profile,
          resolved,
        },
        res,
        clientGone,
      );
    } finally {
      this.busy.delete(conversationId);
    }
  }

  /** Regenerates the latest assistant answer for the same user message. */
  async regenerate(
    user: AuthenticatedUser,
    conversationId: string,
    assistantMessageId: string,
    res: Response,
    clientGone: AbortSignal,
  ) {
    const conversation = await this.conversations.getOwned(user.id, conversationId);
    const visible = await this.database.db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), isNull(messages.supersededAt)))
      .orderBy(desc(messages.seq))
      .limit(2);
    const [last, previous] = visible;
    if (
      !last ||
      last.id !== assistantMessageId ||
      last.role !== 'assistant' ||
      previous?.role !== 'user'
    ) {
      throw new BadRequestException('Only the latest assistant answer can be regenerated');
    }
    const { profile, resolved } = await this.resolveProfileAndModel(
      conversation.profileKey,
      conversation.modelId,
    );
    const attachmentRows = await this.database.db
      .select()
      .from(messageAttachments)
      .where(eq(messageAttachments.messageId, previous.id));
    if (attachmentRows.length > 0 && !resolved.provider.allowAttachmentContent) {
      throw new ForbiddenException(
        `Sending attachment content to AI provider "${resolved.provider.name}" has not been authorised.`,
      );
    }
    this.acquire(conversationId);
    try {
      await this.database.db
        .update(messages)
        .set({ supersededAt: new Date() })
        .where(eq(messages.id, last.id));
      const history = await this.history(conversationId, previous.seq);
      await this.execute(
        {
          user,
          conversationId,
          userMessage: previous,
          history,
          attachments: attachmentRows.map((a) => ({ fileName: a.fileName, content: a.content })),
          profile,
          resolved,
        },
        res,
        clientGone,
      );
    } finally {
      this.busy.delete(conversationId);
    }
  }

  private acquire(conversationId: string): void {
    if (this.busy.has(conversationId))
      throw new ConflictException('An answer is already being generated in this conversation');
    this.busy.add(conversationId);
  }

  private titleFrom(content: string): string {
    const line = content.replace(/\s+/g, ' ').trim();
    return line.length > 80 ? `${line.slice(0, 77)}…` : line || DEFAULT_TITLE;
  }

  private async resolveProfileAndModel(profileKey: string, modelId: string | null) {
    const profile = await this.profiles.requireEnabled(profileKey);
    const resolved = await this.models.resolveForChat(modelId ?? profile.defaultModelId);
    if (!resolved) {
      throw new ConflictException(
        'No AI model is configured. An administrator must configure an AI provider and model first.',
      );
    }
    if (modelId && resolved.model.id !== modelId) {
      throw new BadRequestException('The selected model is not available');
    }
    // Throws 403 when data processing has not been approved for the provider.
    this.registry.get(resolved.provider, { requireApproval: true });
    return { profile, resolved };
  }

  /** Earlier visible turns (complete or stopped), oldest first, excluding messages at or after `beforeSeq`. */
  private async history(conversationId: string, beforeSeq: number | null): Promise<ChatMessage[]> {
    const rows = await this.database.db
      .select({
        role: messages.role,
        content: messages.content,
        status: messages.status,
        seq: messages.seq,
      })
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), isNull(messages.supersededAt)))
      .orderBy(asc(messages.seq));
    return rows
      .filter(
        (r) =>
          (beforeSeq === null || r.seq < beforeSeq) &&
          (r.status === 'complete' || r.status === 'stopped') &&
          r.content,
      )
      .map((r) => ({ role: r.role as 'user' | 'assistant', content: r.content }));
  }

  private async execute(run: PreparedRun, res: Response, clientGone: AbortSignal): Promise<void> {
    const { resolved, profile } = run;
    const provider = this.registry.get(resolved.provider, { requireApproval: true });
    const correlationId = RequestContext.correlationId() ?? randomUUID();
    const started = Date.now();

    const { assistantMessage, runRow } = await this.database.db.transaction(async (tx) => {
      const [assistant] = await tx
        .insert(messages)
        .values({
          conversationId: run.conversationId,
          role: 'assistant',
          content: '',
          status: 'streaming',
          profileKey: profile.key,
          modelId: resolved.model.id,
        })
        .returning();
      const [r] = await tx
        .insert(researchRuns)
        .values({
          conversationId: run.conversationId,
          userId: run.user.id,
          userMessageId: run.userMessage.id,
          assistantMessageId: assistant!.id,
          profileKey: profile.key,
          modelId: resolved.model.id,
          status: 'running',
          correlationId,
        })
        .returning();
      return { assistantMessage: assistant!, runRow: r! };
    });

    // --- Server-Sent Events -------------------------------------------------------------
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const send = (event: StreamEvent) => {
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) res.write(': keep-alive\n\n');
    }, 15_000);

    try {
      const [userDto] = await this.conversations.messageDtos([run.userMessage]);
      send({
        type: 'run.started',
        runId: runRow.id,
        conversationId: run.conversationId,
        userMessage: userDto!,
        assistantMessageId: assistantMessage.id,
      });
      const learn = await this.sources.microsoftLearn(runRow.id);
      const settings = await this.settings.get();

      const outcome = await this.orchestrator.run(
        {
          question: run.userMessage.content,
          history: run.history,
          attachments: run.attachments,
          profile: {
            key: profile.key,
            instructions: profile.instructions,
            complianceAnalysis: profile.complianceAnalysis as 'auto' | 'always' | 'never',
            maxEvidenceItems: profile.maxEvidenceItems,
            fetchFullArticles: profile.fetchFullArticles,
            temperature: profile.temperature,
            language: profile.language as 'auto' | 'en' | 'nl',
          },
          model: {
            deploymentName: resolved.model.deploymentName,
            supportsStructuredOutput: resolved.model.supportsStructuredOutput,
            maxOutputTokens: resolved.model.maxOutputTokens,
          },
          provider,
          domains: await this.sources.domains(),
          learn: learn.connector,
          learnUnavailableReason: learn.unavailableReason,
          complianceSources: this.sources.complianceSources(
            resolved.provider,
            knowledgeAccess(run.user),
          ),
          organisationSources: this.sources.organisationSources(
            resolved.provider,
            knowledgeAccess(run.user),
          ),
          internalSources: this.sources.internalSources(
            resolved.provider,
            knowledgeAccess(run.user),
          ),
          redactSecrets: settings.redactSecretsBeforeAi,
          signal: clientGone,
        },
        {
          activity: (activity) => send({ type: 'activity', activity }),
          classification: (classification) => send({ type: 'classification', classification }),
          evidence: (citations) => send({ type: 'evidence', citations }),
          delta: (text) => send({ type: 'delta', text }),
        },
      );
      const message = await this.persistOutcome(
        run,
        assistantMessage.id,
        runRow.id,
        outcome,
        started,
      );
      send({ type: 'completed', message });
      this.logger.info(
        {
          runId: runRow.id,
          status: outcome.status,
          durationMs: Date.now() - started,
          evidence: outcome.citations.length,
          cited: outcome.citations.filter((c) => c.cited).length,
          inputTokens: outcome.usage.inputTokens,
          outputTokens: outcome.usage.outputTokens,
          ...(this.config.logging.logConversationContent
            ? { question: run.userMessage.content }
            : {}),
        },
        'Research run finished',
      );
    } catch (error) {
      const message = await this.persistFailure(
        run,
        assistantMessage.id,
        runRow.id,
        error,
        started,
      );
      const code = error instanceof ResearchError ? error.code : 'internal_error';
      if (code === 'cancelled') {
        send({ type: 'completed', message });
      } else {
        this.logger.warn(
          { runId: runRow.id, code, err: error instanceof ResearchError ? error.cause : error },
          'Research run failed',
        );
        send({
          type: 'error',
          code,
          message: message.errorMessage ?? 'The answer could not be generated.',
          assistantMessage: message,
        });
      }
    } finally {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    }
  }

  private estimateCost(
    inputTokens: number,
    outputTokens: number,
    model: PreparedRun['resolved']['model'],
  ): number | null {
    if (model.inputCostPerMillionTokens == null || model.outputCostPerMillionTokens == null)
      return null;
    return (
      (inputTokens / 1e6) * model.inputCostPerMillionTokens +
      (outputTokens / 1e6) * model.outputCostPerMillionTokens
    );
  }

  private citationRows(messageId: string, citations: Citation[], evidence: Evidence[]) {
    return citations.map((c, i) => ({
      messageId,
      index: c.index,
      sourceKind: c.sourceKind,
      evidenceKind: c.evidenceKind,
      title: c.title,
      publisher: c.publisher,
      url: c.url,
      section: c.section,
      pageNumber: c.pageNumber,
      controlId: c.controlId,
      frameworkVersion: c.frameworkVersion,
      publishedAt: c.publishedAt ? new Date(c.publishedAt) : null,
      modifiedAt: c.modifiedAt ? new Date(c.modifiedAt) : null,
      retrievedAt: new Date(c.retrievedAt),
      excerpt: c.excerpt,
      toolExecutionId: evidence[i]?.toolExecutionId ?? null,
      toolName: c.toolName,
      serverName: c.serverName,
      flags: c.flags,
      cited: c.cited,
    }));
  }

  private async persistOutcome(
    run: PreparedRun,
    assistantMessageId: string,
    runId: string,
    outcome: ResearchOutcome,
    started: number,
  ): Promise<Message> {
    const status = outcome.status === 'cancelled' ? 'stopped' : 'complete';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(messages)
        .set({ content: outcome.content, status, verification: outcome.verification })
        .where(eq(messages.id, assistantMessageId));
      if (outcome.citations.length > 0) {
        await tx
          .insert(messageCitations)
          .values(this.citationRows(assistantMessageId, outcome.citations, outcome.evidence));
      }
      await tx
        .update(researchRuns)
        .set({
          status: outcome.status === 'cancelled' ? 'cancelled' : 'completed',
          classification: outcome.classification,
          activities: outcome.activities,
          verification: outcome.verification,
          inputTokens: outcome.usage.inputTokens,
          outputTokens: outcome.usage.outputTokens,
          estimatedCost: this.estimateCost(
            outcome.usage.inputTokens,
            outcome.usage.outputTokens,
            run.resolved.model,
          ),
          finishedAt: new Date(),
          durationMs: Date.now() - started,
        })
        .where(eq(researchRuns.id, runId));
      await tx
        .update(conversations)
        .set({ updatedAt: new Date() })
        .where(eq(conversations.id, run.conversationId));
    });
    return this.loadMessage(assistantMessageId);
  }

  private async persistFailure(
    run: PreparedRun,
    assistantMessageId: string,
    runId: string,
    error: unknown,
    started: number,
  ): Promise<Message> {
    const partial = error instanceof ResearchError ? error.partial : null;
    const code = error instanceof ResearchError ? error.code : 'internal_error';
    const cancelled = code === 'cancelled';
    const userMessage = cancelled
      ? null
      : (USER_ERROR[code] ?? 'The answer could not be generated due to an internal error.');
    try {
      await this.database.db.transaction(async (tx) => {
        await tx
          .update(messages)
          .set({
            content: partial?.content ?? '',
            status: cancelled ? 'stopped' : 'error',
            errorMessage: userMessage,
          })
          .where(eq(messages.id, assistantMessageId));
        if (partial && partial.citations.length > 0) {
          await tx
            .insert(messageCitations)
            .values(this.citationRows(assistantMessageId, partial.citations, partial.evidence));
        }
        await tx
          .update(researchRuns)
          .set({
            status: cancelled ? 'cancelled' : 'failed',
            classification: partial?.classification ?? null,
            activities: partial?.activities ?? [],
            inputTokens: partial?.usage.inputTokens ?? null,
            outputTokens: partial?.usage.outputTokens ?? null,
            error:
              error instanceof Error ? error.message.slice(0, 1000) : String(error).slice(0, 1000),
            finishedAt: new Date(),
            durationMs: Date.now() - started,
          })
          .where(eq(researchRuns.id, runId));
      });
    } catch (persistError) {
      this.logger.error({ err: persistError, runId }, 'Failed to persist research failure');
    }
    return this.loadMessage(assistantMessageId);
  }

  private async loadMessage(id: string): Promise<Message> {
    const [row] = await this.database.db
      .select()
      .from(messages)
      .where(eq(messages.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Message not found');
    const [dto] = await this.conversations.messageDtos([row]);
    return dto!;
  }
}
