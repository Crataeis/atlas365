import {
  and,
  complianceControls,
  complianceFrameworks,
  desc,
  documents,
  eq,
  frameworkVersions,
  knowledgeSources,
  ne,
  type AtlasDatabase,
} from '@atlas365/database';
import {
  registerDocumentVersion,
  type ChunkingOptions,
  type IngestionContext,
  type RegisterResult,
} from '@atlas365/knowledge-engine';
import type {
  DataClassification,
  ImportFormat,
  LifecycleStatus,
  RequirementLevel,
} from '@atlas365/shared-types';
import {
  FrameworkImportError,
  parseControlTable,
  parseOscalCatalog,
  renderControlsMarkdown,
  type ParsedCatalog,
} from './parsers.js';

type FrameworkRow = typeof complianceFrameworks.$inferSelect;

export interface ImportRequest {
  frameworkId: string;
  version: string;
  format: ImportFormat;
  fileName: string;
  data: Uint8Array;
  publicationDate?: string | undefined;
  effectiveDate?: string | undefined;
  lifecycleStatus: LifecycleStatus;
  officialSourceUrl?: string | undefined;
  licenceConfirmed: boolean;
  defaultRequirementLevel: RequirementLevel;
  importedBy: string | null;
}

export interface ImportResult {
  frameworkVersionId: string;
  controlCount: number;
  skipped: ParsedCatalog['skipped'];
  document: RegisterResult;
}

/** Framework content classification: public frameworks are public data; licensed content is confidential. */
export function classificationForLicence(licenceType: string): DataClassification {
  return licenceType === 'restricted' ? 'confidential' : 'public';
}

/** Ensures the (hidden) knowledge source that holds a framework's searchable documents. */
async function frameworkSource(db: AtlasDatabase, framework: FrameworkRow): Promise<string> {
  const [existing] = await db
    .select()
    .from(knowledgeSources)
    .where(eq(knowledgeSources.frameworkId, framework.id))
    .limit(1);
  if (existing) return existing.id;
  const [created] = await db
    .insert(knowledgeSources)
    .values({
      name: `Framework: ${framework.name} (${framework.key})`,
      description: `Content of the ${framework.name} framework (${framework.publisher}).`,
      type: 'upload',
      category: 'compliance-framework',
      classification: classificationForLicence(framework.licenceType),
      licenceNotes: framework.licenceNotes,
      frameworkId: framework.id,
    })
    .returning();
  return created!.id;
}

/**
 * Imports a framework version: parses controls (OSCAL catalog or CSV/JSON table) or registers a
 * framework document, stores structured controls, renders a searchable document (one section per
 * control) and registers it for ingestion. Licence rules are enforced: restricted frameworks need
 * an explicit licence confirmation.
 */
export async function importFrameworkVersion(
  db: AtlasDatabase,
  ingestion: IngestionContext,
  req: ImportRequest,
): Promise<ImportResult> {
  const [framework] = await db
    .select()
    .from(complianceFrameworks)
    .where(eq(complianceFrameworks.id, req.frameworkId))
    .limit(1);
  if (!framework) throw new FrameworkImportError('Framework not found');
  if (framework.licenceType === 'restricted' && !req.licenceConfirmed) {
    throw new FrameworkImportError(
      `${framework.name} content is licence-restricted. Confirm that your organisation is licensed to use this document before importing it.`,
    );
  }
  const [duplicate] = await db
    .select()
    .from(frameworkVersions)
    .where(
      and(
        eq(frameworkVersions.frameworkId, framework.id),
        eq(frameworkVersions.version, req.version),
      ),
    )
    .limit(1);
  if (duplicate)
    throw new FrameworkImportError(`Version ${req.version} of ${framework.name} already exists`);

  let catalog: ParsedCatalog | null = null;
  const text = () => {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(req.data);
    } catch {
      throw new FrameworkImportError('The file is not valid UTF-8 text');
    }
  };
  if (req.format === 'oscal-catalog') {
    let json: unknown;
    try {
      json = JSON.parse(text());
    } catch {
      throw new FrameworkImportError('The OSCAL file is not valid JSON');
    }
    catalog = parseOscalCatalog(json, req.defaultRequirementLevel);
  } else if (req.format === 'controls-csv' || req.format === 'controls-json') {
    catalog = parseControlTable(text(), req.format, req.defaultRequirementLevel);
  }

  const [previous] = await db
    .select({ id: frameworkVersions.id })
    .from(frameworkVersions)
    .where(eq(frameworkVersions.frameworkId, framework.id))
    .orderBy(desc(frameworkVersions.createdAt))
    .limit(1);
  const now = new Date();
  const version = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(frameworkVersions)
      .values({
        frameworkId: framework.id,
        version: req.version,
        publicationDate: req.publicationDate ?? catalog?.publishedAt?.slice(0, 10) ?? null,
        effectiveDate: req.effectiveDate ?? null,
        lifecycleStatus: req.lifecycleStatus,
        officialSourceUrl: req.officialSourceUrl ?? framework.officialSourceUrl,
        importFormat: req.format,
        importedAt: now,
        importedBy: req.importedBy,
        previousVersionId: previous?.id ?? null,
      })
      .returning();
    if (catalog) {
      for (let i = 0; i < catalog.controls.length; i += 250) {
        await tx.insert(complianceControls).values(
          catalog.controls.slice(i, i + 250).map((c, j) => ({
            frameworkVersionId: created!.id,
            ...c,
            sortOrder: i + j,
          })),
        );
      }
    }
    // A new current version supersedes the previous current version (history is retained).
    if (req.lifecycleStatus === 'current') {
      await tx
        .update(frameworkVersions)
        .set({ lifecycleStatus: 'superseded' })
        .where(
          and(
            eq(frameworkVersions.frameworkId, framework.id),
            ne(frameworkVersions.id, created!.id),
            eq(frameworkVersions.lifecycleStatus, 'current'),
          ),
        );
    }
    return created!;
  });

  const sourceId = await frameworkSource(db, framework);
  const isStructured = catalog !== null;
  const docData = isStructured
    ? new TextEncoder().encode(
        renderControlsMarkdown(framework.name, req.version, catalog!.controls),
      )
    : req.data;
  const document = await registerDocumentVersion(ingestion, {
    sourceId,
    title: `${framework.name} ${req.version}`,
    originalUri: `framework:${framework.key}:${req.version}`,
    fileName: isStructured ? `${framework.key}-${req.version}.md` : req.fileName,
    data: docData,
    mediaType: isStructured ? 'text/markdown' : 'application/octet-stream',
    classification: classificationForLicence(framework.licenceType),
    publishedAt: req.publicationDate ?? catalog?.publishedAt?.slice(0, 10),
    effectiveAt: req.effectiveDate,
    createdBy: req.importedBy,
    trigger: 'framework-import',
    frameworkVersionId: version.id,
  });
  await db
    .update(frameworkVersions)
    .set({ documentId: document.documentId })
    .where(eq(frameworkVersions.id, version.id));
  await db
    .update(documents)
    .set({ frameworkVersionId: version.id })
    .where(eq(documents.id, document.documentId));
  return {
    frameworkVersionId: version.id,
    controlCount: catalog?.controls.length ?? 0,
    skipped: catalog?.skipped ?? [],
    document,
  };
}

/**
 * Chunking options for framework documents: structured imports know their control identifiers
 * (one chunk per control); framework documents use pattern detection.
 */
export async function frameworkChunkingOptions(
  db: AtlasDatabase,
  documentId: string,
): Promise<ChunkingOptions | undefined> {
  const [doc] = await db.select().from(documents).where(eq(documents.id, documentId)).limit(1);
  if (!doc?.frameworkVersionId) return undefined;
  const controls = await db
    .select({ controlId: complianceControls.controlId })
    .from(complianceControls)
    .where(eq(complianceControls.frameworkVersionId, doc.frameworkVersionId));
  return controls.length > 0
    ? { knownControlIds: new Set(controls.map((c) => c.controlId)) }
    : { detectControlIds: true };
}
