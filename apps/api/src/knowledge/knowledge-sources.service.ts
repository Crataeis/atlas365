import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  asc,
  count,
  documentVersions,
  documents,
  eq,
  knowledgeDomains,
  knowledgeSources,
  type DatabaseHandle,
} from '@atlas365/database';
import { syncWebsiteSource } from '@atlas365/knowledge-engine';
import { OutboundRequestBlockedError, validateOutboundUrl } from '@atlas365/security';
import type {
  CreateKnowledgeDomainInput,
  CreateKnowledgeSourceInput,
  KnowledgeDomain,
  KnowledgeSource,
  SyncResult,
  UpdateKnowledgeDomainInput,
  UpdateKnowledgeSourceInput,
} from '@atlas365/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { RequestContext } from '../common/request-context.js';
import { DATABASE } from '../common/tokens.js';
import { toIso } from '../common/zod.js';
import { canReadSource, type KnowledgeAccess } from './access.js';
import { KnowledgeRuntime } from './knowledge-runtime.service.js';

type SourceRow = typeof knowledgeSources.$inferSelect;

@Injectable()
export class KnowledgeSourcesService {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    private readonly runtime: KnowledgeRuntime,
    private readonly audit: AuditService,
  ) {}

  private toDto(s: SourceRow, documentCount: number): KnowledgeSource {
    return {
      id: s.id,
      name: s.name,
      description: s.description,
      type: s.type as KnowledgeSource['type'],
      category: s.category as KnowledgeSource['category'],
      classification: s.classification as KnowledgeSource['classification'],
      domains: s.domains,
      websiteUrls: s.websiteUrls,
      allowedRoles: s.allowedRoles as KnowledgeSource['allowedRoles'],
      licenceNotes: s.licenceNotes,
      enabled: s.enabled,
      syncIntervalHours: s.syncIntervalHours,
      lastSyncedAt: toIso(s.lastSyncedAt),
      lastSyncStatus: s.lastSyncStatus as KnowledgeSource['lastSyncStatus'],
      documentCount,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
  }

  async list(access: KnowledgeAccess = undefined): Promise<KnowledgeSource[]> {
    const rows = await this.database.db
      .select()
      .from(knowledgeSources)
      .orderBy(asc(knowledgeSources.name));
    const counts = await this.database.db
      .select({ sourceId: documents.sourceId, n: count() })
      .from(documents)
      .groupBy(documents.sourceId);
    return rows
      .filter((r) => canReadSource(access, r.allowedRoles))
      .map((r) => this.toDto(r, counts.find((c) => c.sourceId === r.id)?.n ?? 0));
  }

  async getRow(id: string): Promise<SourceRow> {
    const [row] = await this.database.db
      .select()
      .from(knowledgeSources)
      .where(eq(knowledgeSources.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Knowledge source not found');
    return row;
  }

  private validateUrls(urls: readonly string[]): void {
    for (const url of urls) {
      try {
        validateOutboundUrl(url, this.runtime.policy);
      } catch (error) {
        if (error instanceof OutboundRequestBlockedError)
          throw new BadRequestException(`websiteUrls: ${url} rejected: ${error.message}`);
        throw error;
      }
    }
  }

  async create(input: CreateKnowledgeSourceInput): Promise<KnowledgeSource> {
    if (input.type === 'website') this.validateUrls(input.websiteUrls);
    const [row] = await this.database.db
      .insert(knowledgeSources)
      .values({
        name: input.name,
        description: input.description,
        type: input.type,
        category: input.category,
        classification: input.classification,
        domains: input.domains,
        websiteUrls: input.type === 'website' ? input.websiteUrls : [],
        allowedRoles: input.allowedRoles,
        licenceNotes: input.licenceNotes ?? null,
        enabled: input.enabled,
        syncIntervalHours: input.type === 'website' ? input.syncIntervalHours : null,
        createdBy: RequestContext.get()?.user?.id ?? null,
      })
      .returning()
      .catch((e: unknown) => {
        if (String((e as { cause?: { code?: string } }).cause?.code) === '23505')
          throw new ConflictException('name: A source with this name already exists');
        throw e;
      });
    await this.audit.record({
      action: 'knowledge_source.created',
      targetType: 'knowledge_source',
      targetId: row!.id,
      details: {
        name: row!.name,
        type: row!.type,
        category: row!.category,
        classification: row!.classification,
      },
    });
    return this.toDto(row!, 0);
  }

  async update(id: string, input: UpdateKnowledgeSourceInput): Promise<KnowledgeSource> {
    const current = await this.getRow(id);
    if (current.category === 'compliance-framework')
      throw new BadRequestException('Framework sources are managed in the Compliance Center');
    if (input.websiteUrls && current.type === 'website') this.validateUrls(input.websiteUrls);
    const [row] = await this.database.db
      .update(knowledgeSources)
      .set({
        ...input,
        ...(current.type !== 'website' ? { websiteUrls: [], syncIntervalHours: null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(knowledgeSources.id, id))
      .returning();
    // Classification changes apply to the source's documents (they inherit it unless set on upload).
    if (input.classification && input.classification !== current.classification) {
      await this.database.db
        .update(documents)
        .set({ classification: input.classification })
        .where(eq(documents.sourceId, id));
    }
    await this.audit.record({
      action: 'knowledge_source.updated',
      targetType: 'knowledge_source',
      targetId: id,
      details: { changed: Object.keys(input) },
    });
    const [{ n } = { n: 0 }] = await this.database.db
      .select({ n: count() })
      .from(documents)
      .where(eq(documents.sourceId, id));
    return this.toDto(row!, n);
  }

  async remove(id: string): Promise<void> {
    const row = await this.getRow(id);
    if (row.category === 'compliance-framework')
      throw new BadRequestException('Framework sources are removed with their framework');
    const keys = await this.database.db
      .select({ key: documentVersions.storageKey })
      .from(documentVersions)
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(eq(documents.sourceId, id));
    await this.database.db.delete(knowledgeSources).where(eq(knowledgeSources.id, id));
    for (const { key } of keys)
      await this.runtime.context.storage.delete(key).catch(() => undefined);
    await this.audit.record({
      action: 'knowledge_source.deleted',
      targetType: 'knowledge_source',
      targetId: id,
      details: { name: row.name, documents: keys.length },
    });
  }

  async sync(id: string): Promise<SyncResult> {
    const source = await this.getRow(id);
    if (source.type !== 'website')
      throw new BadRequestException('Only website sources can be synchronised');
    if (!source.enabled) throw new BadRequestException('The source is disabled');
    const result = await syncWebsiteSource(this.runtime.context, id, this.runtime.policy, {
      createdBy: RequestContext.get()?.user?.id ?? null,
    });
    for (const job of result.toIngest) await this.runtime.enqueue(job);
    await this.audit.record({
      action: 'knowledge_source.synced',
      targetType: 'knowledge_source',
      targetId: id,
      outcome: result.failed > 0 ? 'failure' : 'success',
      details: {
        pages: result.pages,
        changed: result.changed,
        unchanged: result.unchanged,
        failed: result.failed,
      },
    });
    return {
      pages: result.pages,
      changed: result.changed,
      unchanged: result.unchanged,
      failed: result.failed,
    };
  }

  // --- Knowledge domains ---------------------------------------------------------------

  private domainDto(d: typeof knowledgeDomains.$inferSelect): KnowledgeDomain {
    return {
      id: d.id,
      key: d.key,
      name: d.name,
      description: d.description,
      keywords: d.keywords,
      enabled: d.enabled,
    };
  }

  async listDomains(): Promise<KnowledgeDomain[]> {
    const rows = await this.database.db
      .select()
      .from(knowledgeDomains)
      .orderBy(asc(knowledgeDomains.sortOrder), asc(knowledgeDomains.name));
    return rows.map((d) => this.domainDto(d));
  }

  async createDomain(input: CreateKnowledgeDomainInput): Promise<KnowledgeDomain> {
    const [row] = await this.database.db
      .insert(knowledgeDomains)
      .values({
        ...input,
        keywords: [...new Set(input.keywords.map((k) => k.toLowerCase()))],
        sortOrder: 1000,
      })
      .returning()
      .catch((e: unknown) => {
        if (String((e as { cause?: { code?: string } }).cause?.code) === '23505')
          throw new ConflictException('key: A domain with this key already exists');
        throw e;
      });
    await this.audit.record({
      action: 'knowledge_domain.created',
      targetType: 'knowledge_domain',
      targetId: row!.id,
      details: { key: row!.key },
    });
    return this.domainDto(row!);
  }

  async updateDomain(id: string, input: UpdateKnowledgeDomainInput): Promise<KnowledgeDomain> {
    const [row] = await this.database.db
      .update(knowledgeDomains)
      .set({
        ...input,
        ...(input.keywords
          ? { keywords: [...new Set(input.keywords.map((k) => k.toLowerCase()))] }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(knowledgeDomains.id, id))
      .returning();
    if (!row) throw new NotFoundException('Knowledge domain not found');
    await this.audit.record({
      action: 'knowledge_domain.updated',
      targetType: 'knowledge_domain',
      targetId: id,
      details: { changed: Object.keys(input) },
    });
    return this.domainDto(row);
  }
}
