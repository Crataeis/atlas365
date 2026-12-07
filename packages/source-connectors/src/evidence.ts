import type { EvidenceFlag, EvidenceKind, KnowledgeSourceKind } from '@atlas365/shared-types';

/**
 * A unit of retrieved evidence. Everything here comes from a retrieval result; the model never
 * produces evidence fields. `content` is untrusted and must be sanitised before prompting.
 */
export interface Evidence {
  sourceKind: KnowledgeSourceKind;
  evidenceKind: EvidenceKind;
  title: string;
  publisher: string;
  url: string;
  section: string | null;
  pageNumber: number | null;
  controlId: string | null;
  frameworkVersion: string | null;
  publishedAt: Date | null;
  modifiedAt: Date | null;
  retrievedAt: Date;
  content: string;
  toolName: string | null;
  serverName: string | null;
  toolExecutionId: string | null;
  flags: EvidenceFlag[];
  /** Position in the originating result list (0 = best). */
  rank: number;
  /** Query that produced this evidence. */
  query: string | null;
}

export interface ToolExecutionRecord {
  serverId: string | null;
  serverName: string;
  toolName: string;
  arguments: Record<string, unknown>;
  status: 'succeeded' | 'failed' | 'blocked';
  durationMs: number;
  resultCount: number | null;
  responseBytes: number | null;
  error: string | null;
  startedAt: Date;
}

/** Persists tool executions for traceability and returns the stored id. */
export interface ToolExecutionSink {
  record(execution: ToolExecutionRecord): Promise<string | null>;
}

const PREVIEW =
  /\(preview\)|\bpublic preview\b|\bin preview\b|\bpreview feature\b|\bis currently in preview\b/i;
const DEPRECATED = /\bdeprecat(?:ed|ion|es)\b|\bno longer supported\b|\bend of support\b/i;
const RETIRED = /\bretire(?:d|ment|s)?\b|\bwill be retired\b/i;
const LICENSING =
  /\blicen[cs](?:e|es|ing)\b|\bEntra ID P[12]\b|\bMicrosoft 365 E[35]\b|\bOffice 365 E[135]\b|\bBusiness Premium\b|\bEntra ID Governance\b/i;

/** Detects lifecycle and licensing signals in evidence text (application logic, not the model). */
export function detectEvidenceFlags(title: string, content: string): EvidenceFlag[] {
  const flags: EvidenceFlag[] = [];
  const text = `${title}\n${content}`;
  if (PREVIEW.test(text)) flags.push('preview');
  if (DEPRECATED.test(text)) flags.push('deprecated');
  if (RETIRED.test(text)) flags.push('retired');
  if (LICENSING.test(text)) flags.push('licensing');
  return flags;
}

export function publisherForUrl(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (
      /(^|\.)(microsoft\.com|azure\.com|windows\.net|office\.com|microsoft365\.com|github\.com\/microsoft)$/.test(
        host,
      )
    ) {
      return 'Microsoft';
    }
    return host;
  } catch {
    return 'Unknown';
  }
}

/** Returns the URL when it is an absolute http(s) URL, otherwise null. */
export function safeHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}
