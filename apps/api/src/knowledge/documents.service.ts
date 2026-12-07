import { extname } from 'node:path';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  aiModels,
  and,
  asc,
  count,
  desc,
  documentChunks,
  documentEmbeddings,
  documentVersions,
  documents,
  eq,
  ilike,
  inArray,
  knowledgeSources,
  sql,
  syncHistory,
  type DatabaseHandle,
} from '@atlas365/database';
import {
  hybridSearch,
  mediaTypeFor,
  ObjectNotFoundError,
  registerDocumentVersion,
} from '@atlas365/knowledge-engine';
import {
  DOCUMENT_EXTENSIONS,
  MAX_DOCUMENT_BYTES,
  type DataClassification,
  type DocumentChunk,
  type DocumentDetail,
  type DocumentQuery,
  type DocumentVersion,
  type IngestionRun,
  type KnowledgeDocument,
  type KnowledgeSearchInput,
  type KnowledgeSearchResult,
  type Paged,
  type UploadDocumentFields,
  type UploadDocumentResult,
} from '@atlas365/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { RequestContext } from '../common/request-context.js';
import { DATABASE } from '../common/tokens.js';
import { toIso } from '../common/zod.js';
import { canReadSource, type KnowledgeAccess } from './access.js';
import { KnowledgeRuntime } from './knowledge-runtime.service.js';

type DocumentRow = typeof documents.$inferSelect;
type VersionRow = typeof documentVersions.$inferSelect;

const dateIso = (d: Date | null) => (d ? d.toISOString() : null);

@Injectable()
export class DocumentsService {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    private readonly runtime: KnowledgeRuntime,
    private readonly audit: AuditService,
  ) {}

  private async versionDtos(versions: VersionRow[]): Promise<Map<string, DocumentVersion>> {
    const ids = versions.map((v) => v.id);
    const db = this.database.db;
    const [chunkCounts, embedCounts, models] = await Promise.all([
      ids.length
        ? db
            .select({ id: documentChunks.versionId, n: count() })
            .from(documentChunks)
            .where(inArray(documentChunks.versionId, ids))
            .groupBy(documentChunks.versionId)
        : [],
      ids.length
        ? db
            .select({ id: documentChunks.versionId, n: count() })
            .from(documentEmbeddings)
            .innerJoin(documentChunks, eq(documentChunks.id, documentEmbeddings.chunkId))
            .where(inArray(documentChunks.versionId, ids))
            .groupBy(documentChunks.versionId)
        : [],
      db.select({ id: aiModels.id, name: aiModels.displayName }).from(aiModels),
    ]);
    return new Map(
      versions.map((v) => [
        v.id,
        {
          id: v.id,
          versionNumber: v.versionNumber,
          status: v.status as DocumentVersion['status'],
          contentHash: v.contentHash,
          sizeBytes: v.sizeBytes,
          mediaType: v.mediaType,
          pageCount: v.pageCount,
          chunkCount: chunkCounts.find((c) => c.id === v.id)?.n ?? 0,
          embeddedChunkCount: embedCounts.find((c) => c.id === v.id)?.n ?? 0,
          embeddingModel: v.embeddingModelId
            ? (models.find((m) => m.id === v.embeddingModelId)?.name ?? null)
            : null,
          publishedAt: dateIso(v.publishedAt),
          effectiveAt: dateIso(v.effectiveAt),
          modifiedAt: toIso(v.modifiedAt),
          retrievedAt: v.retrievedAt.toISOString(),
          indexedAt: toIso(v.indexedAt),
          supersededAt: toIso(v.supersededAt),
          attempts: v.attempts,
          error: v.error,
          createdAt: v.createdAt.toISOString(),
        },
      ]),
    );
  }

  private async documentDtos(rows: DocumentRow[]): Promise<KnowledgeDocument[]> {
    if (rows.length === 0) return [];
    const db = this.database.db;
    const docIds = rows.map((r) => r.id);
    const [sources, versions] = await Promise.all([
      db
        .select({ id: knowledgeSources.id, name: knowledgeSources.name })
        .from(knowledgeSources)
        .where(inArray(knowledgeSources.id, [...new Set(rows.map((r) => r.sourceId))])),
      db
        .select()
        .from(documentVersions)
        .where(inArray(documentVersions.documentId, docIds))
        .orderBy(desc(documentVersions.versionNumber)),
    ]);
    // Shown version: the newest version when it is newer than the current one (processing or
    // failed), otherwise the current indexed version.
    const shown = rows.map((r) => {
      const newest = versions.find((v) => v.documentId === r.id);
      const current = versions.find((v) => v.id === r.currentVersionId);
      return newest && (!current || newest.versionNumber > current.versionNumber)
        ? newest
        : (current ?? newest);
    });
    const dtos = await this.versionDtos(shown.filter((v): v is VersionRow => !!v));
    return rows.map((r, i) => ({
      id: r.id,
      sourceId: r.sourceId,
      sourceName: sources.find((s) => s.id === r.sourceId)?.name ?? '',
      title: r.title,
      originalUri: r.originalUri,
      classification: r.classification as DataClassification,
      status: r.status as KnowledgeDocument['status'],
      frameworkVersionId: r.frameworkVersionId,
      currentVersion: shown[i] ? (dtos.get(shown[i]!.id) ?? null) : null,
      versionCount: versions.filter((v) => v.documentId === r.id).length,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  /** SQL condition limiting documents to sources the user may read. */
  private accessCondition(access: KnowledgeAccess) {
    if (access === undefined) return undefined;
    const roles = access.length ? access : ['__none__'];
    return sql`${documents.sourceId} IN (SELECT id FROM knowledge_sources WHERE cardinality(allowed_roles) = 0 OR allowed_roles && ARRAY[${sql.join(
      roles.map((r) => sql`${r}`),
      sql`, `,
    )}]::text[])`;
  }

  async list(
    query: DocumentQuery,
    access: KnowledgeAccess = undefined,
  ): Promise<Paged<KnowledgeDocument>> {
    const conditions = [
      this.accessCondition(access),
      query.sourceId ? eq(documents.sourceId, query.sourceId) : undefined,
      query.status ? eq(documents.status, query.status) : undefined,
      query.search
        ? ilike(documents.title, `%${query.search.replace(/[%_\\]/g, (c) => `\\${c}`)}%`)
        : undefined,
    ].filter(Boolean);
    const where = conditions.length ? and(...conditions) : undefined;
    const [rows, [total]] = await Promise.all([
      this.database.db
        .select()
        .from(documents)
        .where(where)
        .orderBy(desc(documents.updatedAt))
        .limit(query.limit)
        .offset(query.offset),
      this.database.db.select({ n: count() }).from(documents).where(where),
    ]);
    return { items: await this.documentDtos(rows), total: total?.n ?? 0 };
  }

  /** Loads a document; documents of sources the user may not read are reported as not found. */
  async getRow(id: string, access: KnowledgeAccess = undefined): Promise<DocumentRow> {
    const [row] = await this.database.db
      .select({ d: documents, allowedRoles: knowledgeSources.allowedRoles })
      .from(documents)
      .innerJoin(knowledgeSources, eq(knowledgeSources.id, documents.sourceId))
      .where(eq(documents.id, id))
      .limit(1);
    if (!row || !canReadSource(access, row.allowedRoles))
      throw new NotFoundException('Document not found');
    return row.d;
  }

  async detail(id: string, access: KnowledgeAccess = undefined): Promise<DocumentDetail> {
    const row = await this.getRow(id, access);
    const [dto] = await this.documentDtos([row]);
    const versions = await this.database.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, id))
      .orderBy(desc(documentVersions.versionNumber));
    const vd = await this.versionDtos(versions);
    return { ...dto!, versions: versions.map((v) => vd.get(v.id)!) };
  }

  async chunks(
    id: string,
    limit: number,
    offset: number,
    access: KnowledgeAccess = undefined,
  ): Promise<Paged<DocumentChunk>> {
    const row = await this.getRow(id, access);
    if (!row.currentVersionId) return { items: [], total: 0 };
    const where = eq(documentChunks.versionId, row.currentVersionId);
    const [rows, [total]] = await Promise.all([
      this.database.db
        .select({ chunk: documentChunks, embedded: documentEmbeddings.chunkId })
        .from(documentChunks)
        .leftJoin(documentEmbeddings, eq(documentEmbeddings.chunkId, documentChunks.id))
        .where(where)
        .orderBy(asc(documentChunks.ordinal))
        .limit(limit)
        .offset(offset),
      this.database.db.select({ n: count() }).from(documentChunks).where(where),
    ]);
    return {
      total: total?.n ?? 0,
      items: rows.map(({ chunk, embedded }) => ({
        id: chunk.id,
        ordinal: chunk.ordinal,
        headingPath: chunk.headingPath,
        pageFrom: chunk.pageFrom,
        pageTo: chunk.pageTo,
        controlId: chunk.controlId,
        text: chunk.text,
        embedded: embedded !== null,
      })),
    };
  }

  async original(
    id: string,
    versionId: string,
    access: KnowledgeAccess = undefined,
  ): Promise<{ data: Uint8Array; fileName: string; mediaType: string }> {
    await this.getRow(id, access);
    const [version] = await this.database.db
      .select()
      .from(documentVersions)
      .where(and(eq(documentVersions.id, versionId), eq(documentVersions.documentId, id)))
      .limit(1);
    if (!version) throw new NotFoundException('Version not found');
    const fileName = String((version.metadata as { fileName?: string }).fileName ?? 'document');
    const data = await this.runtime.context.storage
      .get(version.storageKey)
      .catch((err: unknown) => {
        if (err instanceof ObjectNotFoundError)
          throw new NotFoundException('The original file of this version is not available');
        throw err;
      });
    return { data, fileName, mediaType: version.mediaType };
  }

  async upload(
    fields: UploadDocumentFields,
    file: { originalname: string; buffer: Buffer; size: number } | undefined,
  ): Promise<UploadDocumentResult> {
    if (!file) throw new BadRequestException('file: A file is required');
    if (file.size > MAX_DOCUMENT_BYTES)
      throw new PayloadTooLargeException(`Documents are limited to ${MAX_DOCUMENT_BYTES} bytes`);
    const fileName = file.originalname.replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200);
    const ext = extname(fileName).toLowerCase();
    if (!(DOCUMENT_EXTENSIONS as readonly string[]).includes(ext)) {
      throw new BadRequestException(
        `file: Unsupported file type. Allowed: ${DOCUMENT_EXTENSIONS.join(', ')}`,
      );
    }
    const [source] = await this.database.db
      .select()
      .from(knowledgeSources)
      .where(eq(knowledgeSources.id, fields.sourceId))
      .limit(1);
    if (!source) throw new BadRequestException('sourceId: Knowledge source not found');
    if (source.type !== 'upload' || source.category === 'compliance-framework') {
      throw new BadRequestException(
        'sourceId: Documents can only be uploaded to upload sources (framework content is imported in the Compliance Center)',
      );
    }
    const userId = RequestContext.get()?.user?.id ?? null;
    const reg = await registerDocumentVersion(this.runtime.context, {
      sourceId: source.id,
      title: fields.title ?? fileName.replace(/\.[^.]+$/, ''),
      originalUri: fileName,
      fileName,
      data: new Uint8Array(file.buffer),
      mediaType: mediaTypeFor(fileName) ?? 'application/octet-stream',
      classification: fields.classification ?? (source.classification as DataClassification),
      publishedAt: fields.publishedAt,
      effectiveAt: fields.effectiveAt,
      createdBy: userId,
      trigger: 'upload',
    });
    if (reg.status === 'created')
      await this.runtime.enqueue({ versionId: reg.versionId, runId: reg.runId });
    await this.audit.record({
      action: 'document.uploaded',
      targetType: 'document',
      targetId: reg.documentId,
      details: {
        sourceId: source.id,
        fileName,
        sizeBytes: file.size,
        version: reg.versionNumber,
        status: reg.status,
      },
    });
    const [document] = await this.documentDtos([await this.getRow(reg.documentId)]);
    return { status: reg.status, document: document! };
  }

  /** Re-processes the newest version (e.g. after a failure or an embedding model change). */
  async reindex(id: string): Promise<IngestionRun> {
    const doc = await this.getRow(id);
    const [latest] = await this.database.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, id))
      .orderBy(desc(documentVersions.versionNumber))
      .limit(1);
    if (!latest) throw new BadRequestException('The document has no versions');
    const [run] = await this.database.db
      .insert(syncHistory)
      .values({
        sourceId: doc.sourceId,
        documentId: id,
        versionId: latest.id,
        trigger: latest.status === 'failed' ? 'retry' : 'reindex',
        status: 'queued',
      })
      .returning();
    await this.database.db
      .update(documentVersions)
      .set({ status: 'pending' })
      .where(eq(documentVersions.id, latest.id));
    await this.runtime.enqueue({ versionId: latest.id, runId: run!.id });
    await this.audit.record({
      action: 'document.reindex_requested',
      targetType: 'document',
      targetId: id,
    });
    return (await this.runs({ limit: 1, offset: 0 }, run!.id)).items[0]!;
  }

  async remove(id: string): Promise<void> {
    const doc = await this.getRow(id);
    if (doc.frameworkVersionId)
      throw new BadRequestException('Framework documents are removed with their framework version');
    const keys = await this.database.db
      .select({ key: documentVersions.storageKey })
      .from(documentVersions)
      .where(eq(documentVersions.documentId, id));
    await this.database.db.delete(documents).where(eq(documents.id, id));
    for (const { key } of keys)
      await this.runtime.context.storage.delete(key).catch(() => undefined);
    await this.audit.record({
      action: 'document.deleted',
      targetType: 'document',
      targetId: id,
      details: { title: doc.title, versions: keys.length },
    });
  }

  async runs(
    query: {
      limit: number;
      offset: number;
      sourceId?: string | undefined;
      status?: string | undefined;
    },
    onlyId?: string,
  ): Promise<Paged<IngestionRun>> {
    const conditions = [
      onlyId ? eq(syncHistory.id, onlyId) : undefined,
      query.sourceId ? eq(syncHistory.sourceId, query.sourceId) : undefined,
      query.status ? eq(syncHistory.status, query.status) : undefined,
    ].filter(Boolean);
    const where = conditions.length ? and(...conditions) : undefined;
    const [rows, [total]] = await Promise.all([
      this.database.db
        .select({
          run: syncHistory,
          sourceName: knowledgeSources.name,
          documentTitle: documents.title,
        })
        .from(syncHistory)
        .leftJoin(knowledgeSources, eq(knowledgeSources.id, syncHistory.sourceId))
        .leftJoin(documents, eq(documents.id, syncHistory.documentId))
        .where(where)
        .orderBy(desc(syncHistory.startedAt))
        .limit(query.limit)
        .offset(query.offset),
      this.database.db.select({ n: count() }).from(syncHistory).where(where),
    ]);
    return {
      total: total?.n ?? 0,
      items: rows.map(({ run, sourceName, documentTitle }) => ({
        id: run.id,
        sourceId: run.sourceId,
        sourceName,
        documentId: run.documentId,
        documentTitle,
        trigger: run.trigger as IngestionRun['trigger'],
        status: run.status as IngestionRun['status'],
        detail: run.detail,
        stats: run.stats,
        error: run.error,
        startedAt: run.startedAt.toISOString(),
        finishedAt: toIso(run.finishedAt),
      })),
    };
  }

  async search(
    input: KnowledgeSearchInput,
    access: KnowledgeAccess = undefined,
  ): Promise<KnowledgeSearchResult> {
    // Searching from the admin UI embeds the query only; no document content is sent to the provider.
    const { embedder, reason } = await this.runtime.resolveEmbedder('public');
    const result = await hybridSearch(
      this.database.db,
      input.query,
      {
        categories: input.categories,
        sourceIds: input.sourceIds,
        frameworkVersionIds: input.frameworkVersionIds,
        ...(access !== undefined ? { userRoles: access } : {}),
      },
      input.limit,
      embedder,
      reason,
    );
    return {
      semanticSearch: result.semantic,
      notice: result.notice,
      hits: result.hits.map((h) => ({
        chunkId: h.chunkId,
        documentId: h.documentId,
        documentTitle: h.documentTitle,
        sourceName: h.sourceName,
        category: h.category,
        headingPath: h.headingPath,
        pageFrom: h.pageFrom,
        pageTo: h.pageTo,
        controlId: h.controlId,
        frameworkVersionId: h.frameworkVersionId,
        text: h.text,
        score: Math.round(h.score * 10000) / 10000,
        matchedBy: h.matchedBy,
      })),
    };
  }
}
