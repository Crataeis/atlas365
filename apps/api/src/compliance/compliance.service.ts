import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { alias } from 'drizzle-orm/pg-core';
import {
  and,
  asc,
  complianceControls,
  complianceFrameworks,
  controlMappings,
  count,
  desc,
  documentVersions,
  documents,
  eq,
  frameworkVersions,
  ilike,
  inArray,
  knowledgeSources,
  or,
  users,
  type DatabaseHandle,
} from '@atlas365/database';
import { FrameworkImportError, importFrameworkVersion } from '@atlas365/compliance-engine';
import { createGuardedFetch } from '@atlas365/security';
import type {
  ComplianceControl,
  ComplianceFramework,
  ControlMapping,
  ControlQuery,
  CreateControlMappingInput,
  CreateFrameworkInput,
  FrameworkVersion,
  ImportFrameworkVersionInput,
  ImportFrameworkVersionResult,
  Paged,
  UpdateFrameworkInput,
  UpdateFrameworkVersionInput,
} from '@atlas365/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { RequestContext } from '../common/request-context.js';
import { DATABASE } from '../common/tokens.js';
import { toIso } from '../common/zod.js';
import { KnowledgeRuntime } from '../knowledge/knowledge-runtime.service.js';

type FrameworkRow = typeof complianceFrameworks.$inferSelect;
type VersionRow = typeof frameworkVersions.$inferSelect;
type ControlRow = typeof complianceControls.$inferSelect;

const MAX_IMPORT_BYTES = 30 * 1024 * 1024;

function isUniqueViolation(e: unknown): boolean {
  return String((e as { cause?: { code?: string } }).cause?.code) === '23505';
}

@Injectable()
export class ComplianceService {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    private readonly runtime: KnowledgeRuntime,
    private readonly audit: AuditService,
  ) {}

  // --- Frameworks ------------------------------------------------------------------------

  private async versionDtos(
    rows: VersionRow[],
    frameworks: FrameworkRow[],
  ): Promise<FrameworkVersion[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const docIds = rows.map((r) => r.documentId).filter((d): d is string => !!d);
    const [counts, docs] = await Promise.all([
      this.database.db
        .select({ id: complianceControls.frameworkVersionId, n: count() })
        .from(complianceControls)
        .where(inArray(complianceControls.frameworkVersionId, ids))
        .groupBy(complianceControls.frameworkVersionId),
      docIds.length
        ? this.database.db
            .select({ id: documents.id, status: documents.status, latest: documentVersions.status })
            .from(documents)
            .leftJoin(documentVersions, eq(documentVersions.documentId, documents.id))
            .where(inArray(documents.id, docIds))
            .orderBy(desc(documentVersions.versionNumber))
        : [],
    ]);
    return rows.map((v) => {
      const f = frameworks.find((x) => x.id === v.frameworkId)!;
      const doc = docs.find((d) => d.id === v.documentId);
      const indexStatus = !doc
        ? 'not-indexed'
        : doc.latest === 'processing'
          ? 'processing'
          : doc.latest === 'pending'
            ? 'pending'
            : (doc.status as FrameworkVersion['indexStatus']);
      return {
        id: v.id,
        frameworkId: v.frameworkId,
        frameworkKey: f.key,
        frameworkName: f.name,
        version: v.version,
        publicationDate: v.publicationDate,
        effectiveDate: v.effectiveDate,
        lifecycleStatus: v.lifecycleStatus as FrameworkVersion['lifecycleStatus'],
        officialSourceUrl: v.officialSourceUrl,
        lastVerifiedAt: toIso(v.lastVerifiedAt),
        importFormat: v.importFormat as FrameworkVersion['importFormat'],
        importedAt: toIso(v.importedAt),
        controlCount: counts.find((c) => c.id === v.id)?.n ?? 0,
        documentId: v.documentId,
        indexStatus:
          indexStatus === 'pending' ||
          indexStatus === 'processing' ||
          indexStatus === 'indexed' ||
          indexStatus === 'failed'
            ? indexStatus
            : 'not-indexed',
        previousVersionId: v.previousVersionId,
        createdAt: v.createdAt.toISOString(),
      };
    });
  }

  async listFrameworks(): Promise<ComplianceFramework[]> {
    const frameworks = await this.database.db
      .select()
      .from(complianceFrameworks)
      .orderBy(asc(complianceFrameworks.name));
    const versions = await this.database.db
      .select()
      .from(frameworkVersions)
      .orderBy(desc(frameworkVersions.createdAt));
    const dtos = await this.versionDtos(versions, frameworks);
    return frameworks.map((f) => ({
      id: f.id,
      key: f.key,
      name: f.name,
      publisher: f.publisher,
      description: f.description,
      family: f.family as ComplianceFramework['family'],
      officialSourceUrl: f.officialSourceUrl,
      licenceType: f.licenceType as ComplianceFramework['licenceType'],
      licenceNotes: f.licenceNotes,
      versions: dtos.filter((v) => v.frameworkId === f.id),
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
    }));
  }

  async getFramework(id: string): Promise<ComplianceFramework> {
    const found = (await this.listFrameworks()).find((f) => f.id === id);
    if (!found) throw new NotFoundException('Framework not found');
    return found;
  }

  async createFramework(input: CreateFrameworkInput): Promise<ComplianceFramework> {
    const [row] = await this.database.db
      .insert(complianceFrameworks)
      .values(input)
      .returning()
      .catch((e: unknown) => {
        if (isUniqueViolation(e))
          throw new ConflictException('key: A framework with this key already exists');
        throw e;
      });
    await this.audit.record({
      action: 'framework.created',
      targetType: 'framework',
      targetId: row!.id,
      details: { key: row!.key, licenceType: row!.licenceType },
    });
    return this.getFramework(row!.id);
  }

  async updateFramework(id: string, input: UpdateFrameworkInput): Promise<ComplianceFramework> {
    const [row] = await this.database.db
      .update(complianceFrameworks)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(complianceFrameworks.id, id))
      .returning();
    if (!row) throw new NotFoundException('Framework not found');
    if (input.licenceType) {
      // Framework content classification follows the licence.
      const classification = input.licenceType === 'restricted' ? 'confidential' : 'public';
      const [source] = await this.database.db
        .select()
        .from(knowledgeSources)
        .where(eq(knowledgeSources.frameworkId, id))
        .limit(1);
      if (source) {
        await this.database.db
          .update(knowledgeSources)
          .set({ classification })
          .where(eq(knowledgeSources.id, source.id));
        await this.database.db
          .update(documents)
          .set({ classification })
          .where(eq(documents.sourceId, source.id));
      }
    }
    await this.audit.record({
      action: 'framework.updated',
      targetType: 'framework',
      targetId: id,
      details: { changed: Object.keys(input) },
    });
    return this.getFramework(id);
  }

  async deleteFramework(id: string): Promise<void> {
    const [row] = await this.database.db
      .select()
      .from(complianceFrameworks)
      .where(eq(complianceFrameworks.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Framework not found');
    const [source] = await this.database.db
      .select()
      .from(knowledgeSources)
      .where(eq(knowledgeSources.frameworkId, id))
      .limit(1);
    if (source) await this.deleteSourceObjects(source.id);
    await this.database.db.delete(complianceFrameworks).where(eq(complianceFrameworks.id, id));
    if (source)
      await this.database.db.delete(knowledgeSources).where(eq(knowledgeSources.id, source.id));
    await this.audit.record({
      action: 'framework.deleted',
      targetType: 'framework',
      targetId: id,
      details: { key: row.key },
    });
  }

  private async deleteSourceObjects(sourceId: string, documentId?: string): Promise<void> {
    const keys = await this.database.db
      .select({ key: documentVersions.storageKey })
      .from(documentVersions)
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(documentId ? eq(documents.id, documentId) : eq(documents.sourceId, sourceId));
    for (const { key } of keys)
      await this.runtime.context.storage.delete(key).catch(() => undefined);
  }

  // --- Versions -----------------------------------------------------------------------------

  /** Downloads framework content from an official https URL (non-restricted frameworks only). */
  private async download(url: string): Promise<{ data: Uint8Array; fileName: string }> {
    const fetchImpl = createGuardedFetch({
      ...this.runtime.policy,
      timeoutMs: 60_000,
      maxResponseBytes: MAX_IMPORT_BYTES,
    });
    let res: Response;
    try {
      res = await fetchImpl(url, { headers: { 'user-agent': 'Atlas365-FrameworkImport/0.1' } });
    } catch (error) {
      throw new BadRequestException(
        `sourceUrl: Download failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!res.ok)
      throw new BadRequestException(`sourceUrl: Download failed with HTTP ${res.status}`);
    const fileName = new URL(url).pathname.split('/').pop() || 'download';
    return { data: new Uint8Array(await res.arrayBuffer()), fileName };
  }

  async importVersion(
    frameworkId: string,
    input: ImportFrameworkVersionInput,
    file: { originalname: string; buffer: Buffer; size: number } | undefined,
  ): Promise<ImportFrameworkVersionResult> {
    const [framework] = await this.database.db
      .select()
      .from(complianceFrameworks)
      .where(eq(complianceFrameworks.id, frameworkId))
      .limit(1);
    if (!framework) throw new NotFoundException('Framework not found');
    let payload: { data: Uint8Array; fileName: string };
    if (input.sourceUrl) {
      if (file) throw new BadRequestException('Provide either a file or a sourceUrl, not both');
      if (framework.licenceType === 'restricted') {
        throw new BadRequestException(
          'sourceUrl: Licence-restricted content cannot be downloaded automatically; upload your licensed document instead',
        );
      }
      payload = await this.download(input.sourceUrl);
    } else {
      if (!file) throw new BadRequestException('file: A file or sourceUrl is required');
      if (file.size > MAX_IMPORT_BYTES)
        throw new BadRequestException(`file: Imports are limited to ${MAX_IMPORT_BYTES} bytes`);
      payload = {
        data: new Uint8Array(file.buffer),
        fileName: file.originalname.replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200),
      };
    }
    let result;
    try {
      result = await importFrameworkVersion(this.database.db, this.runtime.context, {
        frameworkId,
        version: input.version,
        format: input.format,
        fileName: payload.fileName,
        data: payload.data,
        publicationDate: input.publicationDate,
        effectiveDate: input.effectiveDate,
        lifecycleStatus: input.lifecycleStatus,
        officialSourceUrl: input.officialSourceUrl,
        licenceConfirmed: input.licenceConfirmed,
        defaultRequirementLevel: input.defaultRequirementLevel,
        importedBy: RequestContext.get()?.user?.id ?? null,
      });
    } catch (error) {
      if (error instanceof FrameworkImportError) throw new BadRequestException(error.message);
      throw error;
    }
    if (result.document.status === 'created') {
      await this.runtime.enqueue({
        versionId: result.document.versionId,
        runId: result.document.runId,
      });
    }
    await this.audit.record({
      action: 'framework_version.imported',
      targetType: 'framework_version',
      targetId: result.frameworkVersionId,
      details: {
        framework: framework.key,
        version: input.version,
        format: input.format,
        controls: result.controlCount,
        skipped: result.skipped.length,
        source: input.sourceUrl ?? 'upload',
        licenceConfirmed: input.licenceConfirmed,
      },
    });
    const frameworks = await this.database.db
      .select()
      .from(complianceFrameworks)
      .where(eq(complianceFrameworks.id, frameworkId));
    const [row] = await this.database.db
      .select()
      .from(frameworkVersions)
      .where(eq(frameworkVersions.id, result.frameworkVersionId));
    const [version] = await this.versionDtos([row!], frameworks);
    return { version: version!, controlCount: result.controlCount, skipped: result.skipped };
  }

  async listVersions(): Promise<FrameworkVersion[]> {
    const frameworks = await this.database.db.select().from(complianceFrameworks);
    const versions = await this.database.db
      .select()
      .from(frameworkVersions)
      .orderBy(desc(frameworkVersions.createdAt));
    return this.versionDtos(versions, frameworks);
  }

  async updateVersion(id: string, input: UpdateFrameworkVersionInput): Promise<FrameworkVersion> {
    const { markVerified, ...fields } = input;
    const now = new Date();
    const [row] = await this.database.db
      .update(frameworkVersions)
      .set({ ...fields, ...(markVerified ? { lastVerifiedAt: now } : {}) })
      .where(eq(frameworkVersions.id, id))
      .returning();
    if (!row) throw new NotFoundException('Framework version not found');
    if (markVerified)
      await this.database.db
        .update(complianceControls)
        .set({ lastVerifiedAt: now })
        .where(eq(complianceControls.frameworkVersionId, id));
    await this.audit.record({
      action: 'framework_version.updated',
      targetType: 'framework_version',
      targetId: id,
      details: { changed: Object.keys(input) },
    });
    const frameworks = await this.database.db
      .select()
      .from(complianceFrameworks)
      .where(eq(complianceFrameworks.id, row.frameworkId));
    return (await this.versionDtos([row], frameworks))[0]!;
  }

  async deleteVersion(id: string): Promise<void> {
    const [row] = await this.database.db
      .select()
      .from(frameworkVersions)
      .where(eq(frameworkVersions.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Framework version not found');
    if (row.documentId) {
      await this.deleteSourceObjects('', row.documentId);
      await this.database.db.delete(documents).where(eq(documents.id, row.documentId));
    }
    await this.database.db.delete(frameworkVersions).where(eq(frameworkVersions.id, id));
    await this.audit.record({
      action: 'framework_version.deleted',
      targetType: 'framework_version',
      targetId: id,
      details: { version: row.version },
    });
  }

  // --- Controls -----------------------------------------------------------------------------

  private controlDto(c: ControlRow, v: VersionRow, f: FrameworkRow): ComplianceControl {
    return {
      id: c.id,
      frameworkVersionId: c.frameworkVersionId,
      frameworkKey: f.key,
      frameworkName: f.name,
      version: v.version,
      controlId: c.controlId,
      parentControlId: c.parentControlId,
      title: c.title,
      description: c.description,
      requirement: c.requirement,
      recommendation: c.recommendation,
      implementationGuidance: c.implementationGuidance,
      applicability: c.applicability,
      requirementLevel: c.requirementLevel as ComplianceControl['requirementLevel'],
      relatedProducts: c.relatedProducts,
      sourceLocation: c.sourceLocation,
      lastVerifiedAt: toIso(c.lastVerifiedAt),
    };
  }

  async listControls(query: ControlQuery): Promise<Paged<ComplianceControl>> {
    const term = query.search ? `%${query.search.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
    const conditions = [
      query.frameworkVersionId
        ? eq(complianceControls.frameworkVersionId, query.frameworkVersionId)
        : undefined,
      query.frameworkKey ? eq(complianceFrameworks.key, query.frameworkKey) : undefined,
      term
        ? or(
            ilike(complianceControls.controlId, term),
            ilike(complianceControls.title, term),
            ilike(complianceControls.requirement, term),
          )
        : undefined,
    ].filter(Boolean);
    const where = conditions.length ? and(...conditions) : undefined;
    const base = () =>
      this.database.db
        .select({ c: complianceControls, v: frameworkVersions, f: complianceFrameworks })
        .from(complianceControls)
        .innerJoin(
          frameworkVersions,
          eq(frameworkVersions.id, complianceControls.frameworkVersionId),
        )
        .innerJoin(
          complianceFrameworks,
          eq(complianceFrameworks.id, frameworkVersions.frameworkId),
        );
    const [rows, [total]] = await Promise.all([
      base()
        .where(where)
        .orderBy(
          asc(complianceFrameworks.name),
          asc(frameworkVersions.version),
          asc(complianceControls.sortOrder),
        )
        .limit(query.limit)
        .offset(query.offset),
      this.database.db
        .select({ n: count() })
        .from(complianceControls)
        .innerJoin(
          frameworkVersions,
          eq(frameworkVersions.id, complianceControls.frameworkVersionId),
        )
        .innerJoin(complianceFrameworks, eq(complianceFrameworks.id, frameworkVersions.frameworkId))
        .where(where),
    ]);
    return { items: rows.map((r) => this.controlDto(r.c, r.v, r.f)), total: total?.n ?? 0 };
  }

  async getControl(id: string): Promise<ComplianceControl> {
    const [row] = await this.database.db
      .select({ c: complianceControls, v: frameworkVersions, f: complianceFrameworks })
      .from(complianceControls)
      .innerJoin(frameworkVersions, eq(frameworkVersions.id, complianceControls.frameworkVersionId))
      .innerJoin(complianceFrameworks, eq(complianceFrameworks.id, frameworkVersions.frameworkId))
      .where(eq(complianceControls.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Control not found');
    return this.controlDto(row.c, row.v, row.f);
  }

  // --- Mappings -----------------------------------------------------------------------------

  async listMappings(query: {
    id?: string;
    controlId?: string | undefined;
    origin?: string | undefined;
    status?: string | undefined;
    limit: number;
    offset: number;
  }): Promise<Paged<ControlMapping>> {
    const conditions = [
      query.id ? eq(controlMappings.id, query.id) : undefined,
      query.controlId
        ? or(
            eq(controlMappings.fromControlId, query.controlId),
            eq(controlMappings.toControlId, query.controlId),
          )
        : undefined,
      query.origin ? eq(controlMappings.origin, query.origin) : undefined,
      query.status ? eq(controlMappings.status, query.status) : undefined,
    ].filter(Boolean);
    const where = conditions.length ? and(...conditions) : undefined;
    const creator = alias(users, 'creator');
    const reviewer = alias(users, 'reviewer');
    const [rows, [total]] = await Promise.all([
      this.database.db
        .select({
          m: controlMappings,
          creator: creator.displayName,
          reviewer: reviewer.displayName,
        })
        .from(controlMappings)
        .leftJoin(creator, eq(creator.id, controlMappings.createdBy))
        .leftJoin(reviewer, eq(reviewer.id, controlMappings.reviewedBy))
        .where(where)
        .orderBy(desc(controlMappings.createdAt))
        .limit(query.limit)
        .offset(query.offset),
      this.database.db.select({ n: count() }).from(controlMappings).where(where),
    ]);
    const controlIds = [...new Set(rows.flatMap((r) => [r.m.fromControlId, r.m.toControlId]))];
    const controls = controlIds.length
      ? await this.database.db
          .select({ c: complianceControls, v: frameworkVersions, f: complianceFrameworks })
          .from(complianceControls)
          .innerJoin(
            frameworkVersions,
            eq(frameworkVersions.id, complianceControls.frameworkVersionId),
          )
          .innerJoin(
            complianceFrameworks,
            eq(complianceFrameworks.id, frameworkVersions.frameworkId),
          )
          .where(inArray(complianceControls.id, controlIds))
      : [];
    const ref = (id: string) => {
      const r = controls.find((x) => x.c.id === id)!;
      return {
        id,
        controlId: r.c.controlId,
        title: r.c.title,
        frameworkName: r.f.name,
        version: r.v.version,
      };
    };
    return {
      total: total?.n ?? 0,
      items: rows.map((r) => ({
        id: r.m.id,
        from: ref(r.m.fromControlId),
        to: ref(r.m.toControlId),
        relationship: r.m.relationship as ControlMapping['relationship'],
        origin: r.m.origin as ControlMapping['origin'],
        status: r.m.status as ControlMapping['status'],
        rationale: r.m.rationale,
        sourceReference: r.m.sourceReference,
        createdBy: r.creator,
        reviewedBy: r.reviewer,
        reviewedAt: toIso(r.m.reviewedAt),
        createdAt: r.m.createdAt.toISOString(),
      })),
    };
  }

  async createMapping(input: CreateControlMappingInput): Promise<ControlMapping> {
    const found = await this.database.db
      .select({ id: complianceControls.id, version: complianceControls.frameworkVersionId })
      .from(complianceControls)
      .where(inArray(complianceControls.id, [input.fromControlId, input.toControlId]));
    if (found.length !== 2) throw new BadRequestException('Both controls must exist');
    const userId = RequestContext.get()?.user?.id ?? null;
    const [row] = await this.database.db
      .insert(controlMappings)
      .values({
        ...input,
        createdBy: userId,
        // Organisation mappings entered by a compliance administrator are approved by that action;
        // official mappings are recorded as approved because they reference the publisher.
        status: 'approved',
        reviewedBy: userId,
        reviewedAt: new Date(),
      })
      .returning()
      .catch((e: unknown) => {
        if (isUniqueViolation(e)) throw new ConflictException('This mapping already exists');
        throw e;
      });
    await this.audit.record({
      action: 'control_mapping.created',
      targetType: 'control_mapping',
      targetId: row!.id,
      details: { origin: input.origin, relationship: input.relationship },
    });
    return this.mappingById(row!.id);
  }

  private async mappingById(id: string): Promise<ControlMapping> {
    const [found] = (await this.listMappings({ id, limit: 1, offset: 0 })).items;
    if (!found) throw new NotFoundException('Mapping not found');
    return found;
  }

  async reviewMapping(id: string, status: 'approved' | 'rejected'): Promise<ControlMapping> {
    const [row] = await this.database.db
      .update(controlMappings)
      .set({ status, reviewedBy: RequestContext.get()?.user?.id ?? null, reviewedAt: new Date() })
      .where(eq(controlMappings.id, id))
      .returning();
    if (!row) throw new NotFoundException('Mapping not found');
    await this.audit.record({
      action: `control_mapping.${status}`,
      targetType: 'control_mapping',
      targetId: id,
      details: { origin: row.origin },
    });
    return this.mappingById(id);
  }

  async deleteMapping(id: string): Promise<void> {
    const [row] = await this.database.db
      .delete(controlMappings)
      .where(eq(controlMappings.id, id))
      .returning();
    if (!row) throw new NotFoundException('Mapping not found');
    await this.audit.record({
      action: 'control_mapping.deleted',
      targetType: 'control_mapping',
      targetId: id,
    });
  }
}
