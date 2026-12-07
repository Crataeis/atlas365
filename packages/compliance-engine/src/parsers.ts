import { parse as parseCsv } from 'csv-parse/sync';
import { z } from 'zod';
import type { RequirementLevel } from '@atlas365/shared-types';
import { requirementLevelSchema } from '@atlas365/shared-types';

/** A control as read from a framework source. Identifiers always come from the source. */
export interface ParsedControl {
  controlId: string;
  parentControlId: string | null;
  title: string;
  description: string | null;
  requirement: string | null;
  recommendation: string | null;
  implementationGuidance: string | null;
  applicability: string | null;
  requirementLevel: RequirementLevel;
  relatedProducts: string[];
  sourceLocation: string | null;
}

export interface ParsedCatalog {
  title: string | null;
  version: string | null;
  publishedAt: string | null;
  lastModified: string | null;
  controls: ParsedControl[];
  skipped: { controlId: string; reason: string }[];
}

export class FrameworkImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FrameworkImportError';
  }
}

// ---------------------------------------------------------------------------
// OSCAL catalog (e.g. NIST SP 800-53 rev5 published by NIST in OSCAL JSON)
// ---------------------------------------------------------------------------

interface OscalProp {
  name: string;
  value: string;
  class?: string;
}
interface OscalPart {
  id?: string;
  name: string;
  props?: OscalProp[];
  prose?: string;
  parts?: OscalPart[];
}
interface OscalParam {
  id: string;
  label?: string;
  guidelines?: { prose: string }[];
  select?: { 'how-many'?: string; choice?: string[] };
}
interface OscalControl {
  id: string;
  title: string;
  class?: string;
  props?: OscalProp[];
  params?: OscalParam[];
  parts?: OscalPart[];
  controls?: OscalControl[];
}
interface OscalGroup {
  id?: string;
  title?: string;
  controls?: OscalControl[];
  groups?: OscalGroup[];
}

const oscalShape = z.object({
  catalog: z.object({
    metadata: z.object({
      title: z.string(),
      version: z.string().optional(),
      'last-modified': z.string().optional(),
      published: z.string().optional(),
    }),
    groups: z.array(z.unknown()).optional(),
    controls: z.array(z.unknown()).optional(),
  }),
});

function label(props: OscalProp[] | undefined): string | null {
  const labels = (props ?? []).filter((p) => p.name === 'label');
  return (labels.find((p) => !p.class) ?? labels[0])?.value ?? null;
}

function resolveParams(text: string, params: Map<string, OscalParam>): string {
  return text.replace(/\{\{\s*insert:\s*param,\s*([^}\s]+)\s*\}\}/g, (_m, id: string) => {
    const p = params.get(id);
    if (!p) return '[Assignment: organization-defined value]';
    if (p.select?.choice?.length) {
      const how = p.select['how-many'] === 'one-or-more' ? 'one or more' : 'one';
      return `[Selection (${how}): ${p.select.choice.map((c) => resolveParams(c, params)).join('; ')}]`;
    }
    return `[Assignment: organization-defined ${p.label ?? p.guidelines?.[0]?.prose ?? 'value'}]`;
  });
}

function renderStatement(part: OscalPart, params: Map<string, OscalParam>, depth = 0): string[] {
  const lines: string[] = [];
  const l = label(part.props);
  if (part.prose)
    lines.push(
      `${'  '.repeat(Math.max(0, depth - 1))}${l ? `${l} ` : ''}${resolveParams(part.prose, params)}`,
    );
  for (const sub of part.parts ?? []) lines.push(...renderStatement(sub, params, depth + 1));
  return lines;
}

/** Parses an OSCAL catalog. Withdrawn controls are skipped and reported. */
export function parseOscalCatalog(json: unknown, defaultLevel: RequirementLevel): ParsedCatalog {
  const shape = oscalShape.safeParse(json);
  if (!shape.success)
    throw new FrameworkImportError(
      'The file is not an OSCAL catalog (catalog.metadata.title is missing)',
    );
  const catalog = (
    json as {
      catalog: {
        metadata: Record<string, string>;
        groups?: OscalGroup[];
        controls?: OscalControl[];
      };
    }
  ).catalog;
  const controls: ParsedControl[] = [];
  const skipped: ParsedCatalog['skipped'] = [];

  const visit = (control: OscalControl, parent: string | null, groupTitle: string | null) => {
    const controlId = label(control.props) ?? control.id.toUpperCase();
    const status = control.props?.find((p) => p.name === 'status')?.value;
    if (status === 'withdrawn') {
      skipped.push({ controlId, reason: 'withdrawn' });
    } else {
      const params = new Map((control.params ?? []).map((p) => [p.id, p]));
      const statement = control.parts?.find((p) => p.name === 'statement');
      const guidance = control.parts?.find((p) => p.name === 'guidance');
      const level = control.props?.find((p) => p.name === 'implementation-level')?.value ?? null;
      controls.push({
        controlId,
        parentControlId: parent,
        title: control.title,
        description: null,
        requirement: statement ? renderStatement(statement, params).join('\n') || null : null,
        recommendation: null,
        implementationGuidance: guidance?.prose ? resolveParams(guidance.prose, params) : null,
        applicability: level ? `Implementation level: ${level}` : null,
        requirementLevel: defaultLevel,
        relatedProducts: [],
        sourceLocation: groupTitle ? `${groupTitle} › ${controlId}` : controlId,
      });
    }
    for (const enhancement of control.controls ?? []) visit(enhancement, controlId, groupTitle);
  };
  const visitGroup = (group: OscalGroup) => {
    for (const c of group.controls ?? []) visit(c, null, group.title ?? null);
    for (const g of group.groups ?? []) visitGroup(g);
  };
  for (const g of catalog.groups ?? []) visitGroup(g);
  for (const c of catalog.controls ?? []) visit(c, null, null);
  if (controls.length === 0)
    throw new FrameworkImportError('The OSCAL catalog contains no controls');
  return {
    title: catalog.metadata['title'] ?? null,
    version: catalog.metadata['version'] ?? null,
    publishedAt: catalog.metadata['published'] ?? null,
    lastModified: catalog.metadata['last-modified'] ?? null,
    controls,
    skipped,
  };
}

// ---------------------------------------------------------------------------
// Tabular controls (CSV or JSON array), e.g. BIO2 exported from the official spreadsheet, or a
// licensed CIS Benchmark provided by the organisation.
// ---------------------------------------------------------------------------

const COLUMN_ALIASES: Record<keyof ParsedControl, string[]> = {
  controlId: ['control_id', 'controlid', 'id', 'control', 'identifier', 'nummer', 'maatregel'],
  parentControlId: ['parent_control_id', 'parentcontrolid', 'parent', 'parent_id'],
  title: ['title', 'titel', 'name', 'naam'],
  description: ['description', 'beschrijving', 'omschrijving'],
  requirement: ['requirement', 'eis', 'statement', 'norm'],
  recommendation: ['recommendation', 'aanbeveling'],
  implementationGuidance: [
    'implementation_guidance',
    'implementationguidance',
    'guidance',
    'implementatierichtlijn',
    'richtlijn',
  ],
  applicability: ['applicability', 'toepasbaarheid', 'scope'],
  requirementLevel: ['requirement_level', 'requirementlevel', 'level', 'niveau', 'type'],
  relatedProducts: ['related_products', 'relatedproducts', 'products', 'producten'],
  sourceLocation: ['source_location', 'sourcelocation', 'section', 'hoofdstuk', 'location'],
};

function normaliseKey(k: string): string {
  return k
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function pick(row: Record<string, unknown>, field: keyof ParsedControl): string | null {
  for (const alias of COLUMN_ALIASES[field]) {
    for (const [k, v] of Object.entries(row)) {
      if (
        normaliseKey(k) === alias ||
        normaliseKey(k).replace(/_/g, '') === alias.replace(/_/g, '')
      ) {
        const s = v === null || v === undefined ? '' : String(v).trim();
        return s || null;
      }
    }
  }
  return null;
}

const LEVEL_SYNONYMS: Record<string, RequirementLevel> = {
  verplicht: 'mandatory',
  must: 'mandatory',
  required: 'mandatory',
  aanbevolen: 'recommended',
  should: 'recommended',
  recommendation: 'recommended',
  technisch: 'technical',
  organisatorisch: 'organisational',
  organizational: 'organisational',
  informatief: 'informative',
};

/** Parses a CSV or JSON control list. Rows must provide an identifier and a title. */
export function parseControlTable(
  data: string,
  format: 'controls-csv' | 'controls-json',
  defaultLevel: RequirementLevel,
): ParsedCatalog {
  let rows: Record<string, unknown>[];
  if (format === 'controls-json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      throw new FrameworkImportError('The control file is not valid JSON');
    }
    const list = Array.isArray(parsed) ? parsed : (parsed as { controls?: unknown })?.controls;
    if (!Array.isArray(list))
      throw new FrameworkImportError(
        'Expected a JSON array of controls (or an object with a "controls" array)',
      );
    rows = list as Record<string, unknown>[];
  } else {
    try {
      rows = parseCsv(data.replace(/^\uFEFF/, ''), {
        columns: true,
        skip_empty_lines: true,
        trim: true,
        delimiter:
          data.split('\n')[0]?.includes(';') && !data.split('\n')[0]?.includes(',') ? ';' : ',',
        relax_column_count: true,
      }) as Record<string, unknown>[];
    } catch (error) {
      throw new FrameworkImportError(
        `The CSV file could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  const controls: ParsedControl[] = [];
  const skipped: ParsedCatalog['skipped'] = [];
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const controlId = pick(row, 'controlId');
    const title = pick(row, 'title');
    if (!controlId || !title) {
      skipped.push({
        controlId: controlId ?? `row ${i + 2}`,
        reason: 'missing identifier or title',
      });
      return;
    }
    if (seen.has(controlId)) {
      skipped.push({ controlId, reason: 'duplicate identifier' });
      return;
    }
    seen.add(controlId);
    const rawLevel = pick(row, 'requirementLevel')?.toLowerCase() ?? null;
    const level = rawLevel
      ? requirementLevelSchema.safeParse(rawLevel).success
        ? (rawLevel as RequirementLevel)
        : (LEVEL_SYNONYMS[rawLevel] ?? defaultLevel)
      : defaultLevel;
    controls.push({
      controlId,
      parentControlId: pick(row, 'parentControlId'),
      title,
      description: pick(row, 'description'),
      requirement: pick(row, 'requirement'),
      recommendation: pick(row, 'recommendation'),
      implementationGuidance: pick(row, 'implementationGuidance'),
      applicability: pick(row, 'applicability'),
      requirementLevel: level,
      relatedProducts: (pick(row, 'relatedProducts') ?? '')
        .split(/[;|]/)
        .map((s) => s.trim())
        .filter(Boolean),
      sourceLocation: pick(row, 'sourceLocation'),
    });
  });
  if (controls.length === 0)
    throw new FrameworkImportError(
      'No valid controls were found (each row needs an identifier and a title)',
    );
  return { title: null, version: null, publishedAt: null, lastModified: null, controls, skipped };
}

/** Renders controls as Markdown: one section per control, used for search indexing. */
export function renderControlsMarkdown(
  frameworkName: string,
  version: string,
  controls: readonly ParsedControl[],
): string {
  const out = [`# ${frameworkName} ${version}`];
  for (const c of controls) {
    out.push(`## ${c.controlId} ${c.title}`);
    const fields: [string, string | null][] = [
      ['Requirement level', c.requirementLevel],
      ['Description', c.description],
      ['Requirement', c.requirement],
      ['Recommendation', c.recommendation],
      ['Implementation guidance', c.implementationGuidance],
      ['Applicability', c.applicability],
      ['Related products', c.relatedProducts.length ? c.relatedProducts.join(', ') : null],
    ];
    for (const [name, value] of fields) if (value) out.push(`${name}: ${value}`);
  }
  return out.join('\n\n');
}
