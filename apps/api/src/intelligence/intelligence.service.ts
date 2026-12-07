import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Logger } from 'pino';
import { ResearchError, ResearchOrchestrator, type KnowledgeSource } from '@atlas365/ai-core';
import {
  and,
  arrayContains,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  impactAssessments,
  inArray,
  intelligenceItemVersions,
  intelligenceItems,
  intelligenceSources,
  isNull,
  notificationReads,
  notifications,
  or,
  users,
  type DatabaseHandle,
} from '@atlas365/database';
import {
  createFeedFetcher,
  createLearnPageFetcher,
  syncIntelligenceSource,
  type IntelligenceContext,
} from '@atlas365/intelligence-engine';
import type { FetchLike, OutboundPolicy } from '@atlas365/security';
import {
  citationSchema,
  verificationSummarySchema,
  type ImpactAssessment,
  type IntelligenceItem,
  type IntelligenceItemDetail,
  type IntelligenceItemQuery,
  type IntelligenceSource,
  type IntelligenceSummary,
  type IntelligenceSyncResult,
  type NotificationList,
  type Paged,
  type UpdateIntelligenceSourceInput,
} from '@atlas365/shared-types';
import type { Evidence } from '@atlas365/source-connectors';
import { z } from 'zod';
import { AiModelsService } from '../ai/ai-models.service.js';
import { ProviderRegistry } from '../ai/provider-registry.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ResearchSourcesService } from '../chat/research-sources.service.js';
import type { AuthenticatedUser } from '../common/request-context.js';
import { DATABASE, LOGGER, MCP_FETCH_OVERRIDE, OUTBOUND_POLICY } from '../common/tokens.js';
import { toIso } from '../common/zod.js';
import { knowledgeAccess } from '../knowledge/access.js';
import { AssistantProfilesService } from '../profiles/assistant-profiles.service.js';
import { AppSettingsService } from '../settings/app-settings.service.js';

type ItemRow = typeof intelligenceItems.$inferSelect;
type SourceRow = typeof intelligenceSources.$inferSelect;

const IMPACT_PROFILE = 'impact-assessment';

/** Presents one intelligence item as cited evidence for an impact assessment. */
class ItemEvidenceSource implements KnowledgeSource {
  readonly kind = 'intelligence-feed' as const;
  constructor(
    readonly label: string,
    private readonly item: ItemRow,
  ) {}
  async availability() {
    return { available: true, detail: 'Monitored item' };
  }
  async search(): Promise<Evidence[]> {
    const i = this.item;
    const content = [
      i.summary,
      i.status ? `Status: ${i.status}` : null,
      i.plannedDate ? `Planned: ${i.plannedDate}` : null,
      i.releasePhases.length ? `Release phase: ${i.releasePhases.join(', ')}` : null,
      i.severity ? `Severity: ${i.severity}` : null,
      i.products.length ? `Products: ${i.products.join(', ')}` : null,
    ]
      .filter(Boolean)
      .join('\n');
    return [
      {
        sourceKind: 'intelligence-feed',
        evidenceKind: 'documentation',
        title: i.title,
        publisher: this.label,
        url: i.url ?? '',
        section: null,
        pageNumber: null,
        controlId: null,
        frameworkVersion: null,
        publishedAt: i.publishedAt,
        modifiedAt: i.modifiedAt,
        retrievedAt: i.lastSeenAt,
        content,
        toolName: null,
        serverName: null,
        toolExecutionId: null,
        flags: [],
        rank: 0,
        query: null,
      },
    ];
  }
}

@Injectable()
export class IntelligenceService {
  private readonly orchestrator = new ResearchOrchestrator();
  private readonly running = new Set<string>();

  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    @Inject(OUTBOUND_POLICY) private readonly policy: OutboundPolicy,
    @Inject(MCP_FETCH_OVERRIDE) private readonly mcpFetch: FetchLike | null,
    @Inject(LOGGER) private readonly logger: Logger,
    private readonly audit: AuditService,
    private readonly models: AiModelsService,
    private readonly registry: ProviderRegistry,
    private readonly profiles: AssistantProfilesService,
    private readonly settings: AppSettingsService,
    private readonly sources: ResearchSourcesService,
  ) {}

  context(): IntelligenceContext {
    return {
      db: this.database.db,
      fetcher: createFeedFetcher(this.policy),
      fetchLearnPage: createLearnPageFetcher(
        this.database.db,
        this.policy,
        this.mcpFetch ?? undefined,
      ),
    };
  }

  // --- Sources ---------------------------------------------------------------------------

  private sourceDto(s: SourceRow, itemCount: number): IntelligenceSource {
    return {
      id: s.id,
      key: s.key,
      name: s.name,
      description: s.description,
      kind: s.kind as IntelligenceSource['kind'],
      endpoint: s.endpoint,
      category: s.category as IntelligenceSource['category'],
      enabled: s.enabled,
      syncIntervalHours: s.syncIntervalHours,
      lastSyncedAt: toIso(s.lastSyncedAt),
      lastSyncStatus: s.lastSyncStatus as IntelligenceSource['lastSyncStatus'],
      lastError: s.lastError,
      baselineCompletedAt: toIso(s.baselineCompletedAt),
      itemCount,
    };
  }

  async listSources(): Promise<IntelligenceSource[]> {
    const [rows, counts] = await Promise.all([
      this.database.db.select().from(intelligenceSources).orderBy(asc(intelligenceSources.name)),
      this.database.db
        .select({ id: intelligenceItems.sourceId, n: count() })
        .from(intelligenceItems)
        .where(isNull(intelligenceItems.removedAt))
        .groupBy(intelligenceItems.sourceId),
    ]);
    return rows.map((r) => this.sourceDto(r, counts.find((c) => c.id === r.id)?.n ?? 0));
  }

  async updateSource(
    id: string,
    input: UpdateIntelligenceSourceInput,
  ): Promise<IntelligenceSource> {
    const [row] = await this.database.db
      .update(intelligenceSources)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(intelligenceSources.id, id))
      .returning();
    if (!row) throw new NotFoundException('Intelligence source not found');
    await this.audit.record({
      action: 'intelligence_source.updated',
      targetType: 'intelligence_source',
      targetId: id,
      details: { ...input },
    });
    return (await this.listSources()).find((s) => s.id === id)!;
  }

  async sync(id: string): Promise<IntelligenceSyncResult> {
    const [source] = await this.database.db
      .select()
      .from(intelligenceSources)
      .where(eq(intelligenceSources.id, id))
      .limit(1);
    if (!source) throw new NotFoundException('Intelligence source not found');
    if (this.running.has(id))
      throw new ConflictException('A synchronisation of this source is already running');
    this.running.add(id);
    try {
      const result = await syncIntelligenceSource(this.context(), id);
      await this.audit.record({
        action: 'intelligence_source.synced',
        targetType: 'intelligence_source',
        targetId: id,
        details: { ...result },
      });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.audit.record({
        action: 'intelligence_source.synced',
        targetType: 'intelligence_source',
        targetId: id,
        outcome: 'failure',
        details: { error: message.slice(0, 300) },
      });
      throw new BadRequestException(`Synchronisation failed: ${message.slice(0, 300)}`);
    } finally {
      this.running.delete(id);
    }
  }

  // --- Items -----------------------------------------------------------------------------

  private itemDto(i: ItemRow, sourceName: string): IntelligenceItem {
    return {
      id: i.id,
      sourceId: i.sourceId,
      sourceName,
      externalId: i.externalId,
      category: i.category as IntelligenceItem['category'],
      title: i.title,
      summary: i.summary,
      url: i.url,
      products: i.products,
      domains: i.domains,
      status: i.status,
      releasePhases: i.releasePhases,
      severity: i.severity,
      flags: i.flags as IntelligenceItem['flags'],
      publishedAt: toIso(i.publishedAt),
      modifiedAt: toIso(i.modifiedAt),
      plannedDate: i.plannedDate,
      firstSeenAt: i.firstSeenAt.toISOString(),
      lastSeenAt: i.lastSeenAt.toISOString(),
      version: i.version,
      removedAt: toIso(i.removedAt),
    };
  }

  async listItems(q: IntelligenceItemQuery): Promise<Paged<IntelligenceItem>> {
    const term = q.search ? `%${q.search.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
    const conditions = [
      q.includeRemoved ? undefined : isNull(intelligenceItems.removedAt),
      q.category ? eq(intelligenceItems.category, q.category) : undefined,
      q.flag ? arrayContains(intelligenceItems.flags, [q.flag]) : undefined,
      q.sourceId ? eq(intelligenceItems.sourceId, q.sourceId) : undefined,
      q.domain ? arrayContains(intelligenceItems.domains, [q.domain]) : undefined,
      term
        ? or(
            ilike(intelligenceItems.title, term),
            ilike(intelligenceItems.summary, term),
            ilike(intelligenceItems.externalId, term),
          )
        : undefined,
      q.changedSince ? gte(intelligenceItems.lastChangedAt, new Date(q.changedSince)) : undefined,
    ].filter(Boolean);
    const where = conditions.length ? and(...conditions) : undefined;
    const [rows, [total]] = await Promise.all([
      this.database.db
        .select({ i: intelligenceItems, sourceName: intelligenceSources.name })
        .from(intelligenceItems)
        .innerJoin(intelligenceSources, eq(intelligenceSources.id, intelligenceItems.sourceId))
        .where(where)
        .orderBy(desc(intelligenceItems.lastChangedAt), desc(intelligenceItems.publishedAt))
        .limit(q.limit)
        .offset(q.offset),
      this.database.db.select({ n: count() }).from(intelligenceItems).where(where),
    ]);
    return { items: rows.map((r) => this.itemDto(r.i, r.sourceName)), total: total?.n ?? 0 };
  }

  private async itemRow(id: string): Promise<{ i: ItemRow; sourceName: string }> {
    const [row] = await this.database.db
      .select({ i: intelligenceItems, sourceName: intelligenceSources.name })
      .from(intelligenceItems)
      .innerJoin(intelligenceSources, eq(intelligenceSources.id, intelligenceItems.sourceId))
      .where(eq(intelligenceItems.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Item not found');
    return row;
  }

  private assessmentDto(
    a: typeof impactAssessments.$inferSelect,
    createdBy: string | null,
  ): ImpactAssessment {
    const citations = z.array(citationSchema).safeParse(a.citations);
    const verification = verificationSummarySchema.safeParse(a.verification);
    return {
      id: a.id,
      itemId: a.itemId,
      status: a.status as ImpactAssessment['status'],
      content: a.content,
      citations: citations.success ? citations.data : [],
      verification: verification.success ? verification.data : null,
      error: a.error,
      createdBy,
      createdAt: a.createdAt.toISOString(),
    };
  }

  async itemDetail(id: string): Promise<IntelligenceItemDetail> {
    const { i, sourceName } = await this.itemRow(id);
    const [versions, assessments] = await Promise.all([
      this.database.db
        .select()
        .from(intelligenceItemVersions)
        .where(eq(intelligenceItemVersions.itemId, id))
        .orderBy(desc(intelligenceItemVersions.version)),
      this.database.db
        .select({ a: impactAssessments, name: users.displayName })
        .from(impactAssessments)
        .leftJoin(users, eq(users.id, impactAssessments.createdBy))
        .where(eq(impactAssessments.itemId, id))
        .orderBy(desc(impactAssessments.createdAt)),
    ]);
    return {
      ...this.itemDto(i, sourceName),
      versions: versions.map((v) => ({
        version: v.version,
        retrievedAt: v.retrievedAt.toISOString(),
        changes: v.changes,
      })),
      assessments: assessments.map((r) => this.assessmentDto(r.a, r.name)),
    };
  }

  async summary(): Promise<IntelligenceSummary> {
    const db = this.database.db;
    const active = isNull(intelligenceItems.removedAt);
    const since = new Date(Date.now() - 14 * 24 * 3600_000);
    const withSource = () =>
      db
        .select({ i: intelligenceItems, sourceName: intelligenceSources.name })
        .from(intelligenceItems)
        .innerJoin(intelligenceSources, eq(intelligenceSources.id, intelligenceItems.sourceId));
    const [counts, deprecationCount, changed, deprecations, critical, sources] = await Promise.all([
      db
        .select({ c: intelligenceItems.category, n: count() })
        .from(intelligenceItems)
        .where(active)
        .groupBy(intelligenceItems.category),
      db
        .select({ n: count() })
        .from(intelligenceItems)
        .where(and(active, arrayContains(intelligenceItems.flags, ['deprecation']))),
      // Only real changes after the baseline: versions > 1 or items first seen after the baseline.
      withSource()
        .where(
          and(
            active,
            gte(intelligenceItems.lastChangedAt, since),
            or(
              gte(intelligenceItems.version, 2),
              gte(intelligenceItems.firstSeenAt, intelligenceSources.baselineCompletedAt),
            ),
          ),
        )
        .orderBy(desc(intelligenceItems.lastChangedAt))
        .limit(20),
      withSource()
        .where(and(active, arrayContains(intelligenceItems.flags, ['deprecation'])))
        .orderBy(desc(intelligenceItems.lastChangedAt))
        .limit(20),
      withSource()
        .where(and(active, eq(intelligenceItems.severity, 'Critical')))
        .orderBy(desc(intelligenceItems.publishedAt))
        .limit(10),
      this.listSources(),
    ]);
    const n = (c: string) => counts.find((x) => x.c === c)?.n ?? 0;
    return {
      totals: {
        updates: n('update'),
        securityAdvisories: n('security-advisory'),
        deprecations: deprecationCount[0]?.n ?? 0,
        frameworkUpdates: n('framework-update'),
      },
      changedLast14Days: changed.map((r) => this.itemDto(r.i, r.sourceName)),
      deprecations: deprecations.map((r) => this.itemDto(r.i, r.sourceName)),
      criticalAdvisories: critical.map((r) => this.itemDto(r.i, r.sourceName)),
      sources,
    };
  }

  // --- Impact assessments -------------------------------------------------------------------

  /**
   * Generates an AI impact assessment for an item, grounded in the item itself (cited as evidence),
   * Microsoft Learn and, where relevant, compliance sources. Clearly stored as AI-generated.
   */
  async assess(user: AuthenticatedUser, id: string): Promise<ImpactAssessment> {
    const { i, sourceName } = await this.itemRow(id);
    const profile =
      (await this.profiles.getByKey(IMPACT_PROFILE)) ??
      (await this.profiles.requireEnabled((await this.settings.get()).defaultProfileKey));
    const resolved = await this.models.resolveForChat(profile.defaultModelId);
    if (!resolved)
      throw new ConflictException(
        'No AI model is configured. An administrator must configure an AI provider and model first.',
      );
    const provider = this.registry.get(resolved.provider, { requireApproval: true });
    const question = [
      `Assess the impact of this ${i.category === 'security-advisory' ? 'security advisory' : i.category === 'framework-update' ? 'framework update' : 'Microsoft 365 change'} for our organisation:`,
      `"${i.title}" (${sourceName}${i.status ? `, status: ${i.status}` : ''}${i.plannedDate ? `, ${i.plannedDate}` : ''}).`,
      i.summary.slice(0, 1500),
    ].join('\n');
    let status: 'completed' | 'failed' = 'completed';
    let content = '';
    let citations: unknown[] = [];
    let verification: unknown = null;
    let error: string | null = null;
    try {
      const learn = await this.sources.microsoftLearn(null);
      const outcome = await this.orchestrator.run(
        {
          question,
          history: [],
          attachments: [],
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
            knowledgeAccess(user),
          ),
          organisationSources: this.sources.organisationSources(
            resolved.provider,
            knowledgeAccess(user),
          ),
          internalSources: [
            new ItemEvidenceSource(sourceName, i),
            ...this.sources.internalSources(resolved.provider, knowledgeAccess(user)),
          ],
          redactSecrets: (await this.settings.get()).redactSecretsBeforeAi,
          signal: AbortSignal.timeout(180_000),
        },
        {
          activity: () => undefined,
          classification: () => undefined,
          evidence: () => undefined,
          delta: () => undefined,
        },
      );
      content = outcome.content;
      citations = outcome.citations;
      verification = outcome.verification;
    } catch (e) {
      status = 'failed';
      error =
        e instanceof ResearchError
          ? `${e.code}: ${e.message}`.slice(0, 500)
          : e instanceof Error
            ? e.message.slice(0, 500)
            : 'Assessment failed';
      this.logger.warn({ itemId: id, error }, 'Impact assessment failed');
    }
    const [row] = await this.database.db
      .insert(impactAssessments)
      .values({
        itemId: id,
        itemVersion: i.version,
        status,
        content,
        citations,
        verification,
        error,
        modelId: resolved.model.id,
        createdBy: user.id,
      })
      .returning();
    await this.audit.record({
      action: 'impact_assessment.created',
      targetType: 'intelligence_item',
      targetId: id,
      outcome: status === 'completed' ? 'success' : 'failure',
    });
    return this.assessmentDto(row!, user.displayName);
  }

  // --- Notifications ----------------------------------------------------------------------

  async notifications(userId: string, limit: number): Promise<NotificationList> {
    const db = this.database.db;
    const rows = await db
      .select({ n: notifications, readAt: notificationReads.readAt })
      .from(notifications)
      .leftJoin(
        notificationReads,
        and(
          eq(notificationReads.notificationId, notifications.id),
          eq(notificationReads.userId, userId),
        ),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(limit);
    const [[total], [read]] = await Promise.all([
      db.select({ n: count() }).from(notifications),
      db.select({ n: count() }).from(notificationReads).where(eq(notificationReads.userId, userId)),
    ]);
    return {
      total: total?.n ?? 0,
      unread: Math.max(0, (total?.n ?? 0) - (read?.n ?? 0)),
      items: rows.map(({ n, readAt }) => ({
        id: n.id,
        kind: n.kind as NotificationList['items'][number]['kind'],
        title: n.title,
        body: n.body,
        itemId: n.itemId,
        read: readAt !== null,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  }

  async markRead(userId: string, ids: string[] | 'all'): Promise<void> {
    const targets =
      ids === 'all'
        ? (await this.database.db.select({ id: notifications.id }).from(notifications)).map(
            (r) => r.id,
          )
        : (
            await this.database.db
              .select({ id: notifications.id })
              .from(notifications)
              .where(inArray(notifications.id, ids))
          ).map((r) => r.id);
    if (targets.length === 0) return;
    for (let i = 0; i < targets.length; i += 500) {
      await this.database.db
        .insert(notificationReads)
        .values(targets.slice(i, i + 500).map((notificationId) => ({ notificationId, userId })))
        .onConflictDoNothing();
    }
  }
}
