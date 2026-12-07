import type { KnowledgeSource } from '@atlas365/ai-core';
import {
  and,
  complianceFrameworks,
  desc,
  documentVersions,
  eq,
  frameworkVersions,
  inArray,
  type AtlasDatabase,
} from '@atlas365/database';
import {
  countSearchable,
  hybridSearch,
  providerAllowsClassification,
  type EmbedderResolver,
  type SearchFilters,
} from '@atlas365/knowledge-engine';
import type {
  DataClassification,
  FrameworkFamily,
  KnowledgeSourceKind,
} from '@atlas365/shared-types';
import type { Evidence } from '@atlas365/source-connectors';

const ALL_CLASSIFICATIONS: DataClassification[] = ['public', 'internal', 'confidential'];

export interface KnowledgeBaseSourceOptions {
  db: AtlasDatabase;
  resolveEmbedder: EmbedderResolver;
  kind: KnowledgeSourceKind;
  label: string;
  /** Content selection: a source category, or the current version(s) of a framework family. */
  scope:
    | { category: 'internal-knowledge' | 'organisation-policy' }
    | { frameworkFamily: FrameworkFamily };
  /** The chat provider that will receive retrieved content (data-processing rules). */
  chatProvider: { name: string; dataProcessingApproved: boolean; allowAttachmentContent: boolean };
  /** Roles of the requesting user (per-source access control); undefined = unrestricted. */
  userRoles?: readonly string[] | undefined;
  maxResults?: number;
}

/**
 * Knowledge source backed by the knowledge base (hybrid search). Availability is determined from
 * indexed content and from whether the chat provider may receive that content's classification.
 * Compliance sources use the framework family's current version(s); framework versions are never
 * hard-coded.
 */
export class KnowledgeBaseSource implements KnowledgeSource {
  readonly kind: KnowledgeSourceKind;
  readonly label: string;
  private filters: SearchFilters | null = null;

  constructor(private readonly options: KnowledgeBaseSourceOptions) {
    this.kind = options.kind;
    this.label = options.label;
  }

  private allowedClassifications(): DataClassification[] {
    return ALL_CLASSIFICATIONS.filter((c) =>
      providerAllowsClassification(this.options.chatProvider, c),
    );
  }

  private async scopeFilters(): Promise<SearchFilters | null> {
    if (this.filters) return this.filters;
    const scope = this.options.scope;
    const access =
      this.options.userRoles !== undefined ? { userRoles: this.options.userRoles } : {};
    if ('category' in scope) {
      this.filters = { categories: [scope.category], ...access };
      return this.filters;
    }
    const versions = await this.options.db
      .select({ id: frameworkVersions.id, status: frameworkVersions.lifecycleStatus })
      .from(frameworkVersions)
      .innerJoin(complianceFrameworks, eq(complianceFrameworks.id, frameworkVersions.frameworkId))
      .where(
        and(
          eq(complianceFrameworks.family, scope.frameworkFamily),
          inArray(frameworkVersions.lifecycleStatus, ['current', 'draft']),
        ),
      )
      .orderBy(desc(frameworkVersions.createdAt));
    const current = versions.filter((v) => v.status === 'current');
    const ids = (current.length ? current : versions).map((v) => v.id);
    if (ids.length === 0) return null;
    this.filters = { categories: ['compliance-framework'], frameworkVersionIds: ids, ...access };
    return this.filters;
  }

  async availability(): Promise<{ available: boolean; detail: string }> {
    const filters = await this.scopeFilters();
    if (!filters)
      return { available: false, detail: `No current ${this.label} version has been imported` };
    const total = await countSearchable(this.options.db, filters);
    if (total === 0)
      return {
        available: false,
        detail: `No ${this.label} content has been ingested into the knowledge base`,
      };
    const allowed = this.allowedClassifications();
    const permitted = await countSearchable(this.options.db, {
      ...filters,
      classifications: allowed,
    });
    if (permitted === 0) {
      return {
        available: false,
        detail: `${this.label} content exists, but AI provider "${this.options.chatProvider.name}" is not approved to process its classification`,
      };
    }
    return { available: true, detail: `${permitted} indexed section(s)` };
  }

  async search(query: string, signal?: AbortSignal): Promise<Evidence[]> {
    const filters = await this.scopeFilters();
    if (!filters) return [];
    // The question itself is sent to the embedding provider, so it needs data-processing approval.
    const { embedder, reason } = await this.options.resolveEmbedder('public');
    const result = await hybridSearch(
      this.options.db,
      query,
      { ...filters, classifications: this.allowedClassifications() },
      this.options.maxResults ?? 4,
      embedder,
      reason,
      signal,
    );
    if (result.hits.length === 0) return [];

    const versionIds = [...new Set(result.hits.map((h) => h.versionId))];
    const versions = await this.options.db
      .select()
      .from(documentVersions)
      .where(inArray(documentVersions.id, versionIds));
    const fwIds = [
      ...new Set(result.hits.map((h) => h.frameworkVersionId).filter((v): v is string => !!v)),
    ];
    const frameworks = fwIds.length
      ? await this.options.db
          .select({ v: frameworkVersions, f: complianceFrameworks })
          .from(frameworkVersions)
          .innerJoin(
            complianceFrameworks,
            eq(complianceFrameworks.id, frameworkVersions.frameworkId),
          )
          .where(inArray(frameworkVersions.id, fwIds))
      : [];

    return result.hits.map((hit, rank): Evidence => {
      const version = versions.find((v) => v.id === hit.versionId);
      const fw = frameworks.find((x) => x.v.id === hit.frameworkVersionId);
      const isWeb = /^https:\/\//.test(hit.originalUri);
      const section = hit.headingPath?.split(' > ').pop() ?? null;
      return {
        sourceKind: this.kind,
        evidenceKind: 'documentation',
        title: fw ? `${fw.f.name} ${fw.v.version}` : hit.documentTitle,
        publisher: fw ? fw.f.publisher : hit.sourceName,
        url: fw
          ? (fw.v.officialSourceUrl ??
            fw.f.officialSourceUrl ??
            `/compliance/frameworks/${fw.f.id}`)
          : isWeb
            ? hit.originalUri
            : `/knowledge/documents/${hit.documentId}`,
        section,
        pageNumber: hit.pageFrom,
        controlId: hit.controlId,
        frameworkVersion: fw?.v.version ?? null,
        publishedAt: fw?.v.publicationDate
          ? new Date(fw.v.publicationDate)
          : (version?.publishedAt ?? null),
        modifiedAt: version?.modifiedAt ?? null,
        retrievedAt: version?.indexedAt ?? version?.retrievedAt ?? new Date(),
        content: hit.text,
        toolName: null,
        serverName: null,
        toolExecutionId: null,
        flags: [],
        rank,
        query,
      };
    });
  }
}
