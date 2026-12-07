import type { ReactElement } from 'react';
import { Badge, makeStyles, tokens } from '@fluentui/react-components';
import {
  ArrowSyncRegular,
  DismissCircleRegular,
  ErrorCircleRegular,
  ShieldCheckmarkRegular,
  ShieldErrorRegular,
} from '@fluentui/react-icons';
import type {
  IntelligenceCategory,
  IntelligenceFlag,
  IntelligenceItem,
  IntelligenceSource,
  IntelligenceSourceKind,
  Notification,
} from '@atlas365/shared-types';
import type { BadgeColor, BadgeMeta } from '../common/badgeColors';

export const CATEGORY_LABELS: Record<IntelligenceCategory, string> = {
  update: 'Microsoft update',
  'security-advisory': 'Security advisory',
  'framework-update': 'Framework update',
};

export const SOURCE_KIND_LABELS: Record<IntelligenceSourceKind, string> = {
  'm365-roadmap': 'Microsoft 365 roadmap',
  'msrc-cvrf': 'MSRC security updates (CVRF)',
  rss: 'RSS feed',
  'learn-page': 'Microsoft Learn page',
  'github-releases': 'GitHub releases',
};

export const FLAG_META: Record<IntelligenceFlag, BadgeMeta> = {
  preview: { label: 'Preview', color: 'warning' },
  'general-availability': { label: 'GA', color: 'success' },
  deprecation: { label: 'Deprecation', color: 'danger' },
  licensing: { label: 'Licensing', color: 'informative' },
  critical: { label: 'Critical', color: 'severe' },
};

export const SYNC_STATUS_META: Record<IntelligenceSource['lastSyncStatus'], BadgeMeta> = {
  never: { label: 'Never synced', color: 'subtle' },
  running: { label: 'Syncing', color: 'brand' },
  succeeded: { label: 'Succeeded', color: 'success' },
  failed: { label: 'Failed', color: 'danger' },
};

export const NOTIFICATION_KIND_META: Record<
  Notification['kind'],
  { label: string; icon: ReactElement }
> = {
  'new-advisory': { label: 'New security advisory', icon: <ShieldErrorRegular /> },
  deprecation: { label: 'Deprecation', icon: <DismissCircleRegular /> },
  'framework-update': { label: 'Framework update', icon: <ShieldCheckmarkRegular /> },
  'item-changed': { label: 'Item changed', icon: <ArrowSyncRegular /> },
  'source-failure': { label: 'Source failure', icon: <ErrorCircleRegular /> },
};

/** Badge colour for a source-provided severity such as "Critical" or "Important". */
export function severityColor(severity: string): BadgeColor {
  const s = severity.toLowerCase();
  if (s.includes('critical')) return 'danger';
  if (s.includes('important') || s.includes('high')) return 'severe';
  if (s.includes('moderate') || s.includes('medium')) return 'warning';
  if (s.includes('low')) return 'informative';
  return 'subtle';
}

export function SeverityBadge({ severity }: { severity: string | null }) {
  if (!severity) return null;
  return (
    <Badge appearance="filled" color={severityColor(severity)}>
      {severity}
    </Badge>
  );
}

const useStyles = makeStyles({
  badges: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'wrap' },
  notProvided: { color: tokens.colorNeutralForeground3, fontStyle: 'italic' },
});

/** Release phases (as published by the source) and detected flags. */
export function ItemBadges({ item }: { item: Pick<IntelligenceItem, 'releasePhases' | 'flags'> }) {
  const styles = useStyles();
  if (item.releasePhases.length === 0 && item.flags.length === 0) return null;
  return (
    <div className={styles.badges}>
      {item.releasePhases.map((phase) => (
        <Badge key={`phase-${phase}`} appearance="outline" color="brand" size="small">
          {phase}
        </Badge>
      ))}
      {item.flags.map((flag) => (
        <Badge key={flag} appearance="tint" color={FLAG_META[flag].color} size="small">
          {FLAG_META[flag].label}
        </Badge>
      ))}
    </div>
  );
}

/** Placeholder for dates or values the source does not publish. */
export function NotProvided() {
  const styles = useStyles();
  return <span className={styles.notProvided}>Not provided by source</span>;
}

export function itemPath(id: string): string {
  return `/intelligence/items/${encodeURIComponent(id)}`;
}
