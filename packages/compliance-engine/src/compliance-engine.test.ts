import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  complianceControls,
  complianceFrameworks,
  createDatabase,
  documentChunks,
  eq,
  frameworkVersions,
  type DatabaseHandle,
} from '@atlas365/database';
import {
  MemoryStorage,
  hybridSearch,
  ingestDocumentVersion,
  type IngestionContext,
} from '@atlas365/knowledge-engine';
import { frameworkChunkingOptions, importFrameworkVersion } from './importer.js';
import { FrameworkImportError, parseControlTable, parseOscalCatalog } from './parsers.js';

/** Minimal OSCAL catalog in the structure NIST publishes (test fixture). */
const OSCAL = {
  catalog: {
    uuid: '00000000-0000-0000-0000-000000000000',
    metadata: { title: 'Test Catalog', version: '5.2.0', 'last-modified': '2026-10-22T11:30:00Z' },
    groups: [
      {
        id: 'ac',
        title: 'Access Control',
        controls: [
          {
            id: 'ac-2',
            title: 'Account Management',
            props: [
              { name: 'label', value: 'AC-02', class: 'zero-padded' },
              { name: 'label', value: 'AC-2' },
              { name: 'implementation-level', value: 'organization' },
            ],
            params: [
              { id: 'ac-02_odp.01', label: 'prerequisites and criteria' },
              { id: 'ac-02_odp.02', select: { choice: ['disable', 'remove'] } },
            ],
            parts: [
              {
                name: 'statement',
                parts: [
                  {
                    name: 'item',
                    props: [{ name: 'label', value: 'a.' }],
                    prose: 'Define {{ insert: param, ac-02_odp.01 }} for accounts;',
                  },
                  {
                    name: 'item',
                    props: [{ name: 'label', value: 'b.' }],
                    prose: 'Automatically {{ insert: param, ac-02_odp.02 }} inactive accounts.',
                  },
                ],
              },
              { name: 'guidance', prose: 'Examples of account types include emergency accounts.' },
            ],
            controls: [
              {
                id: 'ac-2.1',
                title: 'Automated System Account Management',
                props: [{ name: 'label', value: 'AC-2(1)' }],
                parts: [
                  { name: 'statement', prose: 'Support account management with automation.' },
                ],
              },
              {
                id: 'ac-2.10',
                title: 'Shared Credential Change',
                props: [
                  { name: 'label', value: 'AC-2(10)' },
                  { name: 'status', value: 'withdrawn' },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
};

describe('parsers', () => {
  it('parses OSCAL catalogs with canonical labels, parameters, enhancements and withdrawn controls', () => {
    const c = parseOscalCatalog(OSCAL, 'mandatory');
    expect(c.version).toBe('5.2.0');
    expect(c.controls.map((x) => [x.controlId, x.parentControlId])).toEqual([
      ['AC-2', null],
      ['AC-2(1)', 'AC-2'],
    ]);
    expect(c.controls[0]!.requirement).toBe(
      'a. Define [Assignment: organization-defined prerequisites and criteria] for accounts;\nb. Automatically [Selection (one): disable; remove] inactive accounts.',
    );
    expect(c.controls[0]!.implementationGuidance).toContain('emergency accounts');
    expect(c.controls[0]!.applicability).toBe('Implementation level: organization');
    expect(c.skipped).toEqual([{ controlId: 'AC-2(10)', reason: 'withdrawn' }]);
    expect(() => parseOscalCatalog({ foo: 1 }, 'mandatory')).toThrow(FrameworkImportError);
  });

  it('parses CSV with Dutch headers and semicolons, and JSON tables', () => {
    const csv =
      'Maatregel;Titel;Eis;Niveau;Producten\n5.15;Toegangsbeveiliging;Regels voor toegang zijn vastgesteld;verplicht;Entra ID|Intune\n;Zonder id;x;;\n5.15;Dubbel;x;;\n';
    const c = parseControlTable(csv, 'controls-csv', 'recommended');
    expect(c.controls).toEqual([
      expect.objectContaining({
        controlId: '5.15',
        title: 'Toegangsbeveiliging',
        requirement: 'Regels voor toegang zijn vastgesteld',
        requirementLevel: 'mandatory',
        relatedProducts: ['Entra ID', 'Intune'],
      }),
    ]);
    expect(c.skipped.map((s) => s.reason)).toEqual([
      'missing identifier or title',
      'duplicate identifier',
    ]);
    const j = parseControlTable(
      JSON.stringify({ controls: [{ id: '1.1.1', title: 'Ensure MFA', level: 'technical' }] }),
      'controls-json',
      'mandatory',
    );
    expect(j.controls[0]).toMatchObject({ controlId: '1.1.1', requirementLevel: 'technical' });
    expect(() => parseControlTable('[]', 'controls-json', 'mandatory')).toThrow(
      /No valid controls/,
    );
  });
});

describe('framework import', () => {
  let h: DatabaseHandle;
  let ctx: IngestionContext;
  let nist: string;
  let cis: string;

  beforeAll(async () => {
    h = await createDatabase({ driver: 'pglite' });
    await h.migrate();
    ctx = {
      db: h.db,
      storage: new MemoryStorage(),
      resolveEmbedder: async () => ({ embedder: null, reason: 'none' }),
      chunkingOptions: (id) => frameworkChunkingOptions(h.db, id),
    };
    const [n] = await h.db
      .insert(complianceFrameworks)
      .values({
        key: 'nist-800-53',
        name: 'NIST SP 800-53',
        publisher: 'NIST',
        family: 'nist',
        licenceType: 'public',
        officialSourceUrl: 'https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final',
      })
      .returning();
    const [c] = await h.db
      .insert(complianceFrameworks)
      .values({
        key: 'cis-m365',
        name: 'CIS Microsoft 365 Foundations Benchmark',
        publisher: 'CIS',
        family: 'cis',
        licenceType: 'restricted',
      })
      .returning();
    nist = n!.id;
    cis = c!.id;
  });
  afterAll(async () => h.close());

  const req = (overrides: Partial<Parameters<typeof importFrameworkVersion>[2]>) => ({
    frameworkId: nist,
    version: '5.2.0',
    format: 'oscal-catalog' as const,
    fileName: 'catalog.json',
    data: new TextEncoder().encode(JSON.stringify(OSCAL)),
    lifecycleStatus: 'current' as const,
    licenceConfirmed: false,
    defaultRequirementLevel: 'mandatory' as const,
    importedBy: null,
    ...overrides,
  });

  it('imports structured controls and indexes one chunk per control', async () => {
    const result = await importFrameworkVersion(h.db, ctx, req({}));
    expect(result.controlCount).toBe(2);
    expect(result.document.status).toBe('created');
    const [version] = await h.db
      .select()
      .from(frameworkVersions)
      .where(eq(frameworkVersions.id, result.frameworkVersionId));
    expect(version).toMatchObject({
      officialSourceUrl: 'https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final',
      importFormat: 'oscal-catalog',
      documentId: result.document.documentId,
    });
    await ingestDocumentVersion(ctx, result.document.versionId, result.document.runId);
    const chunks = await h.db
      .select()
      .from(documentChunks)
      .where(eq(documentChunks.documentId, result.document.documentId));
    expect(chunks.map((c) => c.controlId).sort()).toEqual(['AC-2', 'AC-2(1)']);
    const hits = await hybridSearch(
      h.db,
      'inactive accounts disable',
      { categories: ['compliance-framework'], frameworkVersionIds: [result.frameworkVersionId] },
      5,
      null,
    );
    expect(hits.hits[0]!.controlId).toBe('AC-2');
    const byId = await hybridSearch(
      h.db,
      'AC-2',
      { categories: ['compliance-framework'] },
      5,
      null,
    );
    expect(byId.hits[0]!.controlId).toBe('AC-2');
    const enhancement = await hybridSearch(
      h.db,
      'What does AC-2(1) require?',
      { categories: ['compliance-framework'] },
      5,
      null,
    );
    expect(enhancement.hits[0]!.controlId).toBe('AC-2(1)');
  });

  it('rejects duplicate versions and supersedes the previous current version', async () => {
    await expect(importFrameworkVersion(h.db, ctx, req({}))).rejects.toThrow(/already exists/);
    const next = await importFrameworkVersion(h.db, ctx, req({ version: '5.3.0' }));
    const versions = await h.db
      .select()
      .from(frameworkVersions)
      .where(eq(frameworkVersions.frameworkId, nist));
    expect(versions.map((v) => [v.version, v.lifecycleStatus]).sort()).toEqual([
      ['5.2.0', 'superseded'],
      ['5.3.0', 'current'],
    ]);
    expect(versions.find((v) => v.version === '5.3.0')!.previousVersionId).toBe(
      versions.find((v) => v.version === '5.2.0')!.id,
    );
    expect(next.controlCount).toBe(2);
  });

  it('requires licence confirmation for restricted frameworks and stores them as confidential', async () => {
    const csv = new TextEncoder().encode(
      'control_id,title,requirement_level\n1.1.1,Ensure administrative accounts are cloud-only,technical\n',
    );
    const base = req({
      frameworkId: cis,
      version: '5.0.0',
      format: 'controls-csv',
      fileName: 'cis.csv',
      data: csv,
    });
    await expect(importFrameworkVersion(h.db, ctx, base)).rejects.toThrow(/licensed/);
    const ok = await importFrameworkVersion(h.db, ctx, { ...base, licenceConfirmed: true });
    const controls = await h.db
      .select()
      .from(complianceControls)
      .where(eq(complianceControls.frameworkVersionId, ok.frameworkVersionId));
    expect(controls[0]).toMatchObject({ controlId: '1.1.1', requirementLevel: 'technical' });
    const hits = await hybridSearch(
      h.db,
      'cloud-only administrative accounts',
      { classifications: ['public'] },
      5,
      null,
    );
    expect(hits.hits.find((x) => x.controlId === '1.1.1')).toBeUndefined();
  });

  it('imports framework documents and detects control identifiers from the text', async () => {
    const [bio] = await h.db
      .insert(complianceFrameworks)
      .values({
        key: 'bio2',
        name: 'Baseline Informatiebeveiliging Overheid',
        publisher: 'Rijksoverheid',
        family: 'bio',
        licenceType: 'public',
      })
      .returning();
    const md =
      '# BIO2\n\n## 5.15 Toegangsbeveiliging\n\nRegels om de fysieke en logische toegang te beheersen worden vastgesteld.\n\n## 8.5 Beveiligde authenticatie\n\nTechnologieën voor beveiligde authenticatie worden geïmplementeerd.';
    const result = await importFrameworkVersion(
      h.db,
      ctx,
      req({
        frameworkId: bio!.id,
        version: '1.2',
        format: 'document',
        fileName: 'bio2.md',
        data: new TextEncoder().encode(md),
      }),
    );
    expect(result.controlCount).toBe(0);
    await ingestDocumentVersion(ctx, result.document.versionId, result.document.runId);
    const chunks = await h.db
      .select()
      .from(documentChunks)
      .where(eq(documentChunks.documentId, result.document.documentId));
    expect(
      chunks
        .map((c) => c.controlId)
        .filter(Boolean)
        .sort(),
    ).toEqual(['5.15', '8.5']);
    const hits = await hybridSearch(
      h.db,
      'beveiligde authenticatie',
      { frameworkVersionIds: [result.frameworkVersionId] },
      5,
      null,
    );
    expect(hits.hits[0]!.controlId).toBe('8.5');
  });
});
