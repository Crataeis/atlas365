import type {
  Citation,
  EvidenceFlag,
  KnowledgeSourceKind,
  SourceVerificationStatus,
} from '@atlas365/shared-types';

type BadgeColor =
  'brand' | 'danger' | 'important' | 'informative' | 'severe' | 'subtle' | 'success' | 'warning';

export const SOURCE_KIND_LABELS: Record<KnowledgeSourceKind, string> = {
  'microsoft-learn': 'Microsoft Learn',
  'compliance-bio2': 'BIO2',
  'compliance-nist': 'NIST',
  'compliance-cis': 'CIS',
  'organisation-policies': 'Organisation policy',
  'internal-knowledge': 'Internal knowledge',
  'intelligence-feed': 'Intelligence feed',
};

/** Badge colour per source kind, so citations can be told apart at a glance. */
export const SOURCE_KIND_COLORS: Record<KnowledgeSourceKind, BadgeColor> = {
  'microsoft-learn': 'brand',
  'compliance-bio2': 'important',
  'compliance-nist': 'important',
  'compliance-cis': 'important',
  'organisation-policies': 'informative',
  'internal-knowledge': 'subtle',
  'intelligence-feed': 'warning',
};

export function isComplianceCitation(citation: Pick<Citation, 'sourceKind'>): boolean {
  return citation.sourceKind.startsWith('compliance-');
}

/** Where a citation links to: an external web page or a page inside Atlas365. */
export type CitationTarget = { type: 'external'; url: string } | { type: 'internal'; path: string };

/**
 * Resolves a citation URL. Absolute http(s) URLs are external links; app-relative paths such as
 * `/knowledge/documents/<id>` are in-app router links. Anything else is not linked.
 */
export function citationTarget(url: string): CitationTarget | null {
  if (/^\/(?![/\\])\S*$/.test(url)) return { type: 'internal', path: url };
  return isSafeHttpUrl(url) ? { type: 'external', url } : null;
}

export const FLAG_META: Record<EvidenceFlag, { label: string; color: BadgeColor }> = {
  preview: { label: 'Preview', color: 'warning' },
  deprecated: { label: 'Deprecated', color: 'danger' },
  retired: { label: 'Retired', color: 'danger' },
  licensing: { label: 'Licensing', color: 'informative' },
};

export const VERIFICATION_META: Record<
  SourceVerificationStatus,
  { label: string; color: BadgeColor }
> = {
  verified: { label: 'Verified', color: 'success' },
  partially_verified: { label: 'Partially verified', color: 'warning' },
  source_unavailable: { label: 'Source unavailable', color: 'danger' },
  insufficient_evidence: { label: 'Insufficient evidence', color: 'severe' },
  not_applicable: { label: 'Not applicable', color: 'subtle' },
};

export const EVIDENCE_KIND_LABELS: Record<Citation['evidenceKind'], string> = {
  documentation: 'Documentation',
  'code-sample': 'Code sample',
};

/** Cited sources first (by number), then retrieved-but-uncited sources. */
export function partitionCitations(citations: readonly Citation[]): {
  cited: Citation[];
  uncited: Citation[];
} {
  const sorted = [...citations].sort((a, b) => a.index - b.index);
  return { cited: sorted.filter((c) => c.cited), uncited: sorted.filter((c) => !c.cited) };
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
