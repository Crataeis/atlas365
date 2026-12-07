import { extname } from 'node:path';
import {
  and,
  desc,
  documentChunks,
  documentEmbeddings,
  documentVersions,
  documents,
  eq,
  knowledgeSources,
  ne,
  sql,
  syncHistory,
  type AtlasDatabase,
} from '@atlas365/database';
import { sha256Hex } from '@atlas365/security';
import type { DataClassification } from '@atlas365/shared-types';
import { chunkBlocks, embeddingText, type ChunkingOptions } from './chunking.js';
import { extractDocument } from './extraction.js';
import type { ObjectStorage } from './storage.js';

export interface Embedder {
  modelId: string;
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
}

/**
 * Resolves an embedder for content of the given classification. Returns `null` with a reason when
 * no embedding model is configured or the provider is not approved for this classification; the
 * content is then indexed for full-text search only.
 */
export type EmbedderResolver = (
  classification: DataClassification,
) => Promise<{ embedder: Embedder | null; reason: string | null }>;

export interface IngestionContext {
  db: AtlasDatabase;
  storage: ObjectStorage;
  resolveEmbedder: EmbedderResolver;
  /** Optional chunking options per document (framework versions provide known control ids). */
  chunkingOptions?: (documentId: string) => Promise<ChunkingOptions | undefined>;
}

export interface RegisterInput {
  sourceId: string;
  title: string;
  originalUri: string;
  fileName: string;
  data: Uint8Array;
  mediaType: string;
  classification: DataClassification;
  publishedAt?: string | undefined;
  effectiveAt?: string | undefined;
  modifiedAt?: Date | undefined;
  createdBy: string | null;
  trigger: 'upload' | 'sync' | 'framework-import';
  frameworkVersionId?: string | null;
}

export type RegisterResult =
  | {
      status: 'created';
      documentId: string;
      versionId: string;
      versionNumber: number;
      runId: string;
    }
  | {
      status: 'unchanged';
      documentId: string;
      versionId: string;
      versionNumber: number;
      runId: string;
    };

const EMBED_BATCH = 64;

/**
 * Registers a document version. Content is hashed: identical content for the same document is not
 * stored again (duplicate detection), new content becomes a new version and the previous version is
 * kept until the new one is indexed (then marked superseded). The original is stored separately.
 */
export async function registerDocumentVersion(
  ctx: IngestionContext,
  input: RegisterInput,
): Promise<RegisterResult> {
  const hash = sha256Hex(input.data);
  const result = await ctx.db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(documents)
      .where(
        and(eq(documents.sourceId, input.sourceId), eq(documents.originalUri, input.originalUri)),
      )
      .limit(1);
    let documentId = existing?.id;
    if (!documentId) {
      const [created] = await tx
        .insert(documents)
        .values({
          sourceId: input.sourceId,
          title: input.title,
          originalUri: input.originalUri,
          classification: input.classification,
          status: 'pending',
          frameworkVersionId: input.frameworkVersionId ?? null,
          createdBy: input.createdBy,
        })
        .returning();
      documentId = created!.id;
    } else {
      await tx
        .update(documents)
        .set({ title: input.title, classification: input.classification, updatedAt: new Date() })
        .where(eq(documents.id, documentId));
    }
    const [duplicate] = await tx
      .select()
      .from(documentVersions)
      .where(
        and(eq(documentVersions.documentId, documentId), eq(documentVersions.contentHash, hash)),
      )
      .limit(1);
    if (duplicate) {
      const [run] = await tx
        .insert(syncHistory)
        .values({
          sourceId: input.sourceId,
          documentId,
          versionId: duplicate.id,
          trigger: input.trigger,
          status: 'skipped',
          detail: `Content unchanged (identical to version ${duplicate.versionNumber})`,
          finishedAt: new Date(),
        })
        .returning({ id: syncHistory.id });
      return {
        status: 'unchanged' as const,
        documentId,
        versionId: duplicate.id,
        versionNumber: duplicate.versionNumber,
        runId: run!.id,
      };
    }
    const [last] = await tx
      .select({ n: documentVersions.versionNumber })
      .from(documentVersions)
      .where(eq(documentVersions.documentId, documentId))
      .orderBy(desc(documentVersions.versionNumber))
      .limit(1);
    const versionNumber = (last?.n ?? 0) + 1;
    const ext =
      extname(input.fileName)
        .toLowerCase()
        .replace(/[^a-z0-9.]/g, '') || '.bin';
    const storageKey = `documents/${documentId}/v${versionNumber}-${hash.slice(0, 16)}${ext}`;
    const [version] = await tx
      .insert(documentVersions)
      .values({
        documentId,
        versionNumber,
        contentHash: hash,
        storageKey,
        mediaType: input.mediaType,
        sizeBytes: input.data.byteLength,
        status: 'pending',
        metadata: { fileName: input.fileName },
        publishedAt: input.publishedAt ? new Date(input.publishedAt) : null,
        effectiveAt: input.effectiveAt ? new Date(input.effectiveAt) : null,
        modifiedAt: input.modifiedAt ?? null,
      })
      .returning();
    await tx
      .update(documents)
      .set({ status: 'pending', updatedAt: new Date() })
      .where(eq(documents.id, documentId));
    const [run] = await tx
      .insert(syncHistory)
      .values({
        sourceId: input.sourceId,
        documentId,
        versionId: version!.id,
        trigger: input.trigger,
        status: 'queued',
      })
      .returning({ id: syncHistory.id });
    return {
      status: 'created' as const,
      documentId,
      versionId: version!.id,
      versionNumber,
      runId: run!.id,
      storageKey,
    };
  });
  if (result.status === 'created') await ctx.storage.put(result.storageKey, input.data);
  const { storageKey: _ignored, ...rest } = result as typeof result & { storageKey?: string };
  return rest as RegisterResult;
}

export interface IngestionOutcome {
  status: 'indexed' | 'failed';
  chunks: number;
  embedded: number;
  semanticNote: string | null;
  error: string | null;
}

/**
 * Runs the ingestion pipeline for one document version:
 * retrieve original → extract → normalise → metadata → chunk → embed → index.
 * Idempotent: re-running replaces the version's chunks. On success the version becomes the
 * document's current version and older versions are marked superseded (but retained).
 */
export async function ingestDocumentVersion(
  ctx: IngestionContext,
  versionId: string,
  runId: string | null,
  signal?: AbortSignal,
): Promise<IngestionOutcome> {
  const [row] = await ctx.db
    .select({ version: documentVersions, document: documents, source: knowledgeSources })
    .from(documentVersions)
    .innerJoin(documents, eq(documentVersions.documentId, documents.id))
    .innerJoin(knowledgeSources, eq(documents.sourceId, knowledgeSources.id))
    .where(eq(documentVersions.id, versionId))
    .limit(1);
  if (!row) throw new Error(`Document version ${versionId} not found`);
  const { version, document } = row;

  await ctx.db
    .update(documentVersions)
    .set({ status: 'processing', attempts: sql`${documentVersions.attempts} + 1`, error: null })
    .where(eq(documentVersions.id, versionId));
  await ctx.db.update(documents).set({ status: 'processing' }).where(eq(documents.id, document.id));
  if (runId)
    await ctx.db
      .update(syncHistory)
      .set({ status: 'running', startedAt: new Date() })
      .where(eq(syncHistory.id, runId));

  try {
    const data = await ctx.storage.get(version.storageKey);
    const fileName = String(
      (version.metadata as { fileName?: string }).fileName ?? document.originalUri,
    );
    const extracted = await extractDocument(data, fileName);
    const options = (await ctx.chunkingOptions?.(document.id)) ?? {
      detectControlIds: row.source.category === 'compliance-framework',
    };
    const chunks = chunkBlocks(extracted.blocks, options);
    if (chunks.length === 0)
      throw new Error('No text content could be extracted from the document');

    const { embedder, reason } = await ctx.resolveEmbedder(
      document.classification as DataClassification,
    );
    let vectors: number[][] | null = null;
    if (embedder) {
      vectors = [];
      for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
        if (signal?.aborted) throw new Error('Cancelled');
        vectors.push(
          ...(await embedder.embed(chunks.slice(i, i + EMBED_BATCH).map(embeddingText), signal)),
        );
      }
    }

    const normalisedText = extracted.blocks
      .map((b) => (b.kind === 'heading' ? `${'#'.repeat(b.level)} ${b.text}` : b.text))
      .join('\n\n');
    const now = new Date();
    await ctx.db.transaction(async (tx) => {
      await tx.delete(documentChunks).where(eq(documentChunks.versionId, versionId));
      const inserted = await tx
        .insert(documentChunks)
        .values(
          chunks.map((c) => ({
            versionId,
            documentId: document.id,
            ordinal: c.ordinal,
            headingPath: c.headingPath,
            pageFrom: c.pageFrom,
            pageTo: c.pageTo,
            controlId: c.controlId,
            language: c.language,
            text: c.text,
          })),
        )
        .returning({ id: documentChunks.id, ordinal: documentChunks.ordinal });
      if (vectors && embedder) {
        const byOrdinal = new Map(inserted.map((r) => [r.ordinal, r.id]));
        for (let i = 0; i < chunks.length; i += 200) {
          await tx.insert(documentEmbeddings).values(
            chunks.slice(i, i + 200).map((c, j) => ({
              chunkId: byOrdinal.get(c.ordinal)!,
              modelId: embedder.modelId,
              embedding: vectors![i + j]!,
            })),
          );
        }
      }
      await tx
        .update(documentVersions)
        .set({
          status: 'indexed',
          normalisedText,
          pageCount: extracted.pageCount,
          metadata: {
            ...(version.metadata as object),
            format: extracted.format,
            extractedTitle: extracted.title,
            ...extracted.metadata,
          },
          embeddingModelId: embedder?.modelId ?? null,
          indexedAt: now,
          error: null,
        })
        .where(eq(documentVersions.id, versionId));
      // Older versions are retained (history) but no longer searchable.
      await tx
        .update(documentVersions)
        .set({ status: 'superseded', supersededAt: now })
        .where(
          and(
            eq(documentVersions.documentId, document.id),
            ne(documentVersions.id, versionId),
            eq(documentVersions.status, 'indexed'),
          ),
        );
      await tx
        .update(documents)
        .set({ status: 'indexed', currentVersionId: versionId, updatedAt: now })
        .where(eq(documents.id, document.id));
      if (runId) {
        await tx
          .update(syncHistory)
          .set({
            status: 'succeeded',
            finishedAt: now,
            stats: {
              chunks: chunks.length,
              embedded: vectors?.length ?? 0,
              pages: extracted.pageCount ?? 0,
            },
            detail: reason ? `Full-text only: ${reason}` : null,
          })
          .where(eq(syncHistory.id, runId));
      }
    });
    return {
      status: 'indexed',
      chunks: chunks.length,
      embedded: vectors?.length ?? 0,
      semanticNote: reason,
      error: null,
    };
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
    await ctx.db
      .update(documentVersions)
      .set({ status: 'failed', error: message })
      .where(eq(documentVersions.id, versionId));
    // A document with an earlier indexed version stays searchable on that version.
    await ctx.db
      .update(documents)
      .set({ status: document.currentVersionId ? 'indexed' : 'failed', updatedAt: new Date() })
      .where(eq(documents.id, document.id));
    if (runId) {
      await ctx.db
        .update(syncHistory)
        .set({ status: 'failed', finishedAt: new Date(), error: message })
        .where(eq(syncHistory.id, runId));
    }
    return { status: 'failed', chunks: 0, embedded: 0, semanticNote: null, error: message };
  }
}
