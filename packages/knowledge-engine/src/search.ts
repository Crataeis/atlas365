import {
  and,
  desc,
  documentChunks,
  documentEmbeddings,
  documents,
  eq,
  inArray,
  knowledgeSources,
  sql,
  type AtlasDatabase,
} from '@atlas365/database';
import { cosineDistance, type SQL } from 'drizzle-orm';
import type { DataClassification, KnowledgeSourceCategory } from '@atlas365/shared-types';
import type { Embedder } from './ingestion.js';

export interface SearchFilters {
  categories?: readonly KnowledgeSourceCategory[];
  sourceIds?: readonly string[];
  frameworkVersionIds?: readonly string[];
  /** Only content with these classifications is returned (data-processing restrictions). */
  classifications?: readonly DataClassification[];
  /**
   * Roles of the requesting user. When set, sources restricted to other roles are excluded
   * (sources without allowed roles are visible to everyone). Omit for unrestricted access.
   */
  userRoles?: readonly string[];
}

export interface SearchHit {
  chunkId: string;
  documentId: string;
  versionId: string;
  documentTitle: string;
  originalUri: string;
  sourceId: string;
  sourceName: string;
  category: KnowledgeSourceCategory;
  classification: DataClassification;
  frameworkVersionId: string | null;
  headingPath: string | null;
  pageFrom: number | null;
  pageTo: number | null;
  controlId: string | null;
  text: string;
  score: number;
  matchedBy: ('semantic' | 'full-text')[];
}

export interface HybridSearchResult {
  hits: SearchHit[];
  semantic: boolean;
  notice: string | null;
}

const RRF_K = 60;
const CANDIDATES = 40;

const CONTROL_ID_IN_QUERY: readonly RegExp[] = [
  /\b[A-Z]{2}-\d{1,2}(?:\(\d{1,2}\))?(?![\d-])/gi, // NIST SP 800-53 (AC-2, IA-2(1))
  /\b(?:GV|ID|PR|DE|RS|RC)\.[A-Z]{2}-\d{2}\b/gi, // NIST CSF 2.0
  /\b\d{1,2}(?:\.\d{1,2}){1,3}\b/g, // numbered controls (BIO, ISO, CIS)
];

/** Control identifiers mentioned in a query (matched exactly against chunk control ids). */
export function controlIdsInQuery(query: string): string[] {
  const ids = new Set<string>();
  for (const re of CONTROL_ID_IN_QUERY)
    for (const m of query.matchAll(re)) ids.add(m[0].toUpperCase());
  return [...ids].slice(0, 20);
}

/** Builds an OR tsquery from the significant tokens of a natural-language query. */
export function toTsQueryText(query: string): string | null {
  const tokens = [
    ...new Set(
      query
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((t) => t.length >= 2 && t.length <= 40),
    ),
  ].slice(0, 40);
  return tokens.length ? tokens.join(' | ') : null;
}

function filterConditions(f: SearchFilters): SQL[] {
  const conditions: SQL[] = [eq(knowledgeSources.enabled, true)];
  if (f.categories?.length) conditions.push(inArray(knowledgeSources.category, [...f.categories]));
  if (f.sourceIds?.length) conditions.push(inArray(knowledgeSources.id, [...f.sourceIds]));
  if (f.frameworkVersionIds?.length)
    conditions.push(inArray(documents.frameworkVersionId, [...f.frameworkVersionIds]));
  if (f.userRoles) {
    const roles = f.userRoles.length ? f.userRoles : ['__none__'];
    conditions.push(
      sql`(cardinality(${knowledgeSources.allowedRoles}) = 0 OR ${knowledgeSources.allowedRoles} && ARRAY[${sql.join(
        roles.map((r) => sql`${r}`),
        sql`, `,
      )}]::text[])`,
    );
  }
  if (f.classifications) {
    if (f.classifications.length === 0) conditions.push(sql`false`);
    else conditions.push(inArray(documents.classification, [...f.classifications]));
  }
  return conditions;
}

const selection = {
  chunkId: documentChunks.id,
  documentId: documents.id,
  versionId: documentChunks.versionId,
  documentTitle: documents.title,
  originalUri: documents.originalUri,
  sourceId: knowledgeSources.id,
  sourceName: knowledgeSources.name,
  category: knowledgeSources.category,
  classification: documents.classification,
  frameworkVersionId: documents.frameworkVersionId,
  headingPath: documentChunks.headingPath,
  pageFrom: documentChunks.pageFrom,
  pageTo: documentChunks.pageTo,
  controlId: documentChunks.controlId,
  text: documentChunks.text,
};

/**
 * Hybrid retrieval over current document versions of enabled sources: PostgreSQL full-text search
 * (English and Dutch stemming plus exact control identifiers) and pgvector cosine similarity,
 * combined with reciprocal rank fusion. Without an embedder the search is full-text only and the
 * result says so.
 */
export async function hybridSearch(
  db: AtlasDatabase,
  query: string,
  filters: SearchFilters,
  limit: number,
  embedder: Embedder | null,
  embedderUnavailableReason: string | null = null,
  signal?: AbortSignal,
): Promise<HybridSearchResult> {
  const conditions = filterConditions(filters);
  const currentVersion = and(
    eq(documents.id, documentChunks.documentId),
    eq(documents.currentVersionId, documentChunks.versionId),
  );

  const tsText = toTsQueryText(query);
  const fullText = tsText
    ? await db
        .select({ ...selection, rank: sql<number>`ts_rank_cd(${documentChunks.tsv}, q.query)` })
        .from(documentChunks)
        .innerJoin(documents, currentVersion)
        .innerJoin(knowledgeSources, eq(knowledgeSources.id, documents.sourceId))
        .innerJoin(
          sql`(select to_tsquery('english', ${tsText}) || to_tsquery('dutch', ${tsText}) || to_tsquery('simple', ${tsText}) as query) q`,
          sql`true`,
        )
        .where(and(...conditions, sql`${documentChunks.tsv} @@ q.query`))
        .orderBy(desc(sql`ts_rank_cd(${documentChunks.tsv}, q.query)`))
        .limit(CANDIDATES)
    : [];

  // Exact control identifier matches (e.g. "IA-2(1)") rank above lexical/semantic matches.
  const ids = controlIdsInQuery(query);
  const exact = ids.length
    ? await db
        .select({ ...selection, rank: sql<number>`1` })
        .from(documentChunks)
        .innerJoin(documents, currentVersion)
        .innerJoin(knowledgeSources, eq(knowledgeSources.id, documents.sourceId))
        .where(and(...conditions, inArray(sql`upper(${documentChunks.controlId})`, ids)))
        .orderBy(documentChunks.ordinal)
        .limit(CANDIDATES)
    : [];

  let semantic: typeof fullText = [];
  let notice = embedder
    ? null
    : (embedderUnavailableReason ?? 'Semantic search is not configured; full-text search only.');
  if (embedder) {
    try {
      const [vector] = await embedder.embed([query.slice(0, 8000)], signal);
      semantic = await db
        .select({
          ...selection,
          rank: sql<number>`1 - (${cosineDistance(documentEmbeddings.embedding, vector!)})`,
        })
        .from(documentEmbeddings)
        .innerJoin(documentChunks, eq(documentChunks.id, documentEmbeddings.chunkId))
        .innerJoin(documents, currentVersion)
        .innerJoin(knowledgeSources, eq(knowledgeSources.id, documents.sourceId))
        .where(and(...conditions, eq(documentEmbeddings.modelId, embedder.modelId)))
        .orderBy(cosineDistance(documentEmbeddings.embedding, vector!))
        .limit(CANDIDATES);
    } catch (error) {
      notice = `Semantic search failed (${error instanceof Error ? error.message.slice(0, 200) : 'error'}); full-text results only.`;
    }
  }

  const fused = new Map<string, SearchHit>();
  const add = (rows: typeof fullText, kind: 'semantic' | 'full-text', weight = 1) => {
    rows.forEach((r, i) => {
      const contribution = weight / (RRF_K + i + 1);
      const existing = fused.get(r.chunkId);
      if (existing) {
        existing.score += contribution;
        if (!existing.matchedBy.includes(kind)) existing.matchedBy.push(kind);
      } else {
        const { rank: _rank, ...rest } = r;
        fused.set(r.chunkId, {
          ...rest,
          category: rest.category as KnowledgeSourceCategory,
          classification: rest.classification as DataClassification,
          score: contribution,
          matchedBy: [kind],
        });
      }
    });
  };
  add(exact, 'full-text', 3);
  add(fullText, 'full-text');
  add(semantic, 'semantic');
  return {
    hits: [...fused.values()].sort((a, b) => b.score - a.score).slice(0, limit),
    semantic: !!embedder && notice === null,
    notice,
  };
}

/** Number of searchable chunks (current versions of enabled sources) matching the filters. */
export async function countSearchable(db: AtlasDatabase, filters: SearchFilters): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(documentChunks)
    .innerJoin(
      documents,
      and(
        eq(documents.id, documentChunks.documentId),
        eq(documents.currentVersionId, documentChunks.versionId),
      ),
    )
    .innerJoin(knowledgeSources, eq(knowledgeSources.id, documents.sourceId))
    .where(and(...filterConditions(filters)));
  return Number(row?.n ?? 0);
}
