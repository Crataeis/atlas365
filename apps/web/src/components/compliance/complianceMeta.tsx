import { Badge } from '@fluentui/react-components';
import { BuildingRegular, ShieldCheckmarkRegular, SparkleRegular } from '@fluentui/react-icons';
import type {
  ControlMapping,
  FrameworkFamily,
  FrameworkVersion,
  ImportFormat,
  LicenceType,
  LifecycleStatus,
  MappingOrigin,
  RequirementLevel,
} from '@atlas365/shared-types';
import type { BadgeMeta } from '../common/badgeColors';

export const FAMILY_LABELS: Record<FrameworkFamily, string> = {
  bio: 'BIO',
  nist: 'NIST',
  cis: 'CIS',
  iso: 'ISO',
  microsoft: 'Microsoft',
  organisation: 'Organisation',
  other: 'Other',
};

export const LICENCE_META: Record<LicenceType, BadgeMeta & { help: string }> = {
  public: {
    label: 'Public',
    color: 'success',
    help: 'Freely available content (for example government publications).',
  },
  'open-licence': {
    label: 'Open licence',
    color: 'informative',
    help: 'Published under an open licence that permits reuse.',
  },
  restricted: {
    label: 'Restricted',
    color: 'warning',
    help: 'Licensed content such as CIS Benchmarks or ISO standards. It may only be imported from documents your organisation is licensed to use, and cannot be downloaded by Atlas365.',
  },
};

export const LIFECYCLE_META: Record<LifecycleStatus, BadgeMeta> = {
  draft: { label: 'Draft', color: 'subtle' },
  current: { label: 'Current', color: 'success' },
  superseded: { label: 'Superseded', color: 'warning' },
  withdrawn: { label: 'Withdrawn', color: 'danger' },
};

export const INDEX_STATUS_META: Record<FrameworkVersion['indexStatus'], BadgeMeta> = {
  'not-indexed': { label: 'Not indexed', color: 'subtle' },
  pending: { label: 'Pending', color: 'informative' },
  processing: { label: 'Processing', color: 'brand' },
  indexed: { label: 'Indexed', color: 'success' },
  failed: { label: 'Failed', color: 'danger' },
};

export const REQUIREMENT_LEVEL_META: Record<RequirementLevel, BadgeMeta> = {
  mandatory: { label: 'Mandatory', color: 'danger' },
  recommended: { label: 'Recommended', color: 'warning' },
  technical: { label: 'Technical', color: 'informative' },
  organisational: { label: 'Organisational', color: 'brand' },
  informative: { label: 'Informative', color: 'subtle' },
};

export const IMPORT_FORMAT_META: Record<
  ImportFormat,
  { label: string; help: string; accept: string }
> = {
  'oscal-catalog': {
    label: 'OSCAL catalog (JSON)',
    help: 'An OSCAL catalog in JSON, for example the NIST SP 800-53 catalog published by NIST.',
    accept: '.json',
  },
  'controls-csv': {
    label: 'Controls CSV',
    help: 'A CSV file with one control per row.',
    accept: '.csv',
  },
  'controls-json': {
    label: 'Controls JSON',
    help: 'A JSON array with one object per control.',
    accept: '.json',
  },
  document: {
    label: 'Framework document (PDF, DOCX, Markdown)',
    help: 'The framework text. Control identifiers are detected from the text; review the result after the import.',
    accept: '.pdf,.docx,.md,.markdown,.txt',
  },
};

export const CONTROL_COLUMNS = [
  'control_id',
  'title',
  'description',
  'requirement',
  'recommendation',
  'implementation_guidance',
  'applicability',
  'requirement_level',
  'parent_control_id',
  'related_products',
  'source_location',
] as const;

export const RELATIONSHIP_LABELS: Record<ControlMapping['relationship'], string> = {
  equivalent: 'Equivalent to',
  'subset-of': 'Subset of',
  'superset-of': 'Superset of',
  intersects: 'Intersects with',
  related: 'Related to',
};

export const MAPPING_STATUS_META: Record<ControlMapping['status'], BadgeMeta> = {
  proposed: { label: 'Proposed — needs review', color: 'warning' },
  approved: { label: 'Approved', color: 'success' },
  rejected: { label: 'Rejected', color: 'danger' },
};

export const MAPPING_ORIGIN_LABELS: Record<MappingOrigin, string> = {
  official: 'Official (publisher)',
  organisation: 'Organisation',
  'suggested-ai': 'AI suggestion — not official',
};

/**
 * Origin of a mapping. Each origin has a distinct appearance; an AI suggestion is never styled
 * like an official mapping.
 */
export function MappingOriginBadge({ origin }: { origin: MappingOrigin }) {
  const label = MAPPING_ORIGIN_LABELS[origin];
  switch (origin) {
    case 'official':
      return (
        <Badge
          appearance="filled"
          color="success"
          icon={<ShieldCheckmarkRegular />}
          data-origin={origin}
        >
          {label}
        </Badge>
      );
    case 'organisation':
      return (
        <Badge
          appearance="tint"
          color="informative"
          icon={<BuildingRegular />}
          data-origin={origin}
        >
          {label}
        </Badge>
      );
    case 'suggested-ai':
      return (
        <Badge appearance="outline" color="warning" icon={<SparkleRegular />} data-origin={origin}>
          {label}
        </Badge>
      );
  }
}
