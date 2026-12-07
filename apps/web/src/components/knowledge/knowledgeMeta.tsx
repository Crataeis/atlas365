import { Badge } from '@fluentui/react-components';
import type {
  DataClassification,
  DocumentVersion,
  IngestionRun,
  KnowledgeSourceCategory,
  KnowledgeSourceType,
} from '@atlas365/shared-types';
import type { BadgeMeta } from '../common/badgeColors';

export const SOURCE_TYPE_LABELS: Record<KnowledgeSourceType, string> = {
  upload: 'Uploaded documents',
  website: 'Website',
};

export const SOURCE_CATEGORY_LABELS: Record<KnowledgeSourceCategory, string> = {
  'internal-knowledge': 'Internal knowledge',
  'organisation-policy': 'Organisation policy',
  'compliance-framework': 'Compliance framework',
};

export const CLASSIFICATION_META: Record<DataClassification, BadgeMeta & { help: string }> = {
  public: {
    label: 'Public',
    color: 'success',
    help: 'Publicly available content. It may be sent to any AI provider whose data processing is approved.',
  },
  internal: {
    label: 'Internal',
    color: 'warning',
    help: 'Not for publication. Only sent to AI providers whose data processing is approved and whose “attachment/document content” approval is on.',
  },
  confidential: {
    label: 'Confidential',
    color: 'danger',
    help: 'Sensitive content. Like internal content it is only sent to AI providers whose “attachment/document content” approval is on; restrict it to providers your organisation trusts with confidential data.',
  },
};

export const CLASSIFICATIONS = Object.keys(CLASSIFICATION_META) as DataClassification[];

export const DOCUMENT_STATUS_META: Record<DocumentVersion['status'], BadgeMeta> = {
  pending: { label: 'Pending', color: 'informative' },
  processing: { label: 'Processing', color: 'brand' },
  indexed: { label: 'Indexed', color: 'success' },
  failed: { label: 'Failed', color: 'danger' },
  superseded: { label: 'Superseded', color: 'subtle' },
};

export const RUN_STATUS_META: Record<IngestionRun['status'], BadgeMeta> = {
  queued: { label: 'Queued', color: 'informative' },
  running: { label: 'Running', color: 'brand' },
  succeeded: { label: 'Succeeded', color: 'success' },
  failed: { label: 'Failed', color: 'danger' },
  skipped: { label: 'Skipped', color: 'subtle' },
};

export const RUN_TRIGGER_LABELS: Record<IngestionRun['trigger'], string> = {
  upload: 'Upload',
  reindex: 'Re-index',
  sync: 'Website sync',
  'framework-import': 'Framework import',
  retry: 'Retry',
};

export const SYNC_STATUS_META: Record<'never' | 'running' | 'succeeded' | 'failed', BadgeMeta> = {
  never: { label: 'Never synced', color: 'subtle' },
  running: { label: 'Syncing', color: 'brand' },
  succeeded: { label: 'Synced', color: 'success' },
  failed: { label: 'Sync failed', color: 'danger' },
};

export function MetaBadge({ meta, size }: { meta: BadgeMeta; size?: 'small' | 'medium' }) {
  return (
    <Badge appearance="tint" color={meta.color} size={size}>
      {meta.label}
    </Badge>
  );
}

export function ClassificationBadge({ value }: { value: DataClassification }) {
  const meta = CLASSIFICATION_META[value];
  return (
    <Badge appearance="outline" color={meta.color}>
      {meta.label}
    </Badge>
  );
}

/** Human-readable label for an ingestion statistic key such as `embeddedChunks`. */
export function statLabel(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
