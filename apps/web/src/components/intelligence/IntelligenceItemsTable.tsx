import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type { IntelligenceItem } from '@atlas365/shared-types';
import { EMPTY, formatDate } from '../../lib/format';
import { AppLink } from '../common/AppLink';
import { ItemBadges, NotProvided, SeverityBadge, itemPath } from './intelligenceMeta';

const MAX_LISTED = 3;

const useStyles = makeStyles({
  list: { fontSize: tokens.fontSizeBase200 },
  muted: { color: tokens.colorNeutralForeground3 },
  // Fluent tables use fixed column widths: give the title room and keep short columns narrow.
  title: { width: '30%' },
  version: { width: '110px' },
});

function ShortList({
  values,
  names,
}: {
  values: readonly string[];
  names?: Record<string, string>;
}) {
  const styles = useStyles();
  if (values.length === 0) return <>{EMPTY}</>;
  const shown = values.slice(0, MAX_LISTED).map((v) => names?.[v] ?? v);
  return (
    <span className={styles.list} title={values.map((v) => names?.[v] ?? v).join(', ')}>
      {shown.join(', ')}
      {values.length > MAX_LISTED && (
        <span className={styles.muted}> +{values.length - MAX_LISTED}</span>
      )}
    </span>
  );
}

export function VersionBadge({ version }: { version: number }) {
  return version > 1 ? (
    <Badge appearance="tint" color="warning" size="small">
      v{version} · changed
    </Badge>
  ) : (
    <Badge appearance="outline" color="subtle" size="small">
      v{version}
    </Badge>
  );
}

function SourceDate({ value }: { value: string | null }) {
  return value ? <>{formatDate(value)}</> : <NotProvided />;
}

interface Props {
  items: readonly IntelligenceItem[];
  label: string;
  /** Show the severity column (security advisories). */
  showSeverity?: boolean;
  /** Fewer columns, for dashboard lists. */
  compact?: boolean;
  /** Knowledge domain names by key. */
  domainNames?: Record<string, string>;
}

/** Monitored items with their dates exactly as published by the source. */
export function IntelligenceItemsTable({
  items,
  label,
  showSeverity,
  compact,
  domainNames,
}: Props) {
  const styles = useStyles();
  return (
    <Table aria-label={label} size={compact ? 'small' : 'medium'}>
      <TableHeader>
        <TableRow>
          <TableHeaderCell className={styles.title}>Title</TableHeaderCell>
          {!compact && <TableHeaderCell>Status</TableHeaderCell>}
          {showSeverity && <TableHeaderCell>Severity</TableHeaderCell>}
          <TableHeaderCell>Phase / flags</TableHeaderCell>
          {!compact && <TableHeaderCell>Products</TableHeaderCell>}
          {!compact && <TableHeaderCell>Domains</TableHeaderCell>}
          <TableHeaderCell>Planned</TableHeaderCell>
          {!compact && <TableHeaderCell>Published</TableHeaderCell>}
          <TableHeaderCell>Modified</TableHeaderCell>
          <TableHeaderCell className={styles.version}>Version</TableHeaderCell>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => (
          <TableRow key={item.id}>
            <TableCell>
              <TableCellLayout description={item.sourceName}>
                <AppLink to={itemPath(item.id)}>{item.title}</AppLink>
                {item.removedAt && (
                  <Badge appearance="outline" color="danger" size="small">
                    Removed from source
                  </Badge>
                )}
              </TableCellLayout>
            </TableCell>
            {!compact && <TableCell>{item.status ?? EMPTY}</TableCell>}
            {showSeverity && (
              <TableCell>
                {item.severity ? <SeverityBadge severity={item.severity} /> : EMPTY}
              </TableCell>
            )}
            <TableCell>
              <ItemBadges item={item} />
            </TableCell>
            {!compact && (
              <TableCell>
                <ShortList values={item.products} />
              </TableCell>
            )}
            {!compact && (
              <TableCell>
                <ShortList values={item.domains} names={domainNames} />
              </TableCell>
            )}
            {/* Free text from the source (e.g. "Week of October 26, 2026 (Service release 2610)"):
                it must wrap, the table has fixed column widths. */}
            <TableCell>{item.plannedDate ?? EMPTY}</TableCell>
            {!compact && (
              <TableCell>
                <SourceDate value={item.publishedAt} />
              </TableCell>
            )}
            <TableCell>
              <SourceDate value={item.modifiedAt} />
            </TableCell>
            <TableCell>
              <VersionBadge version={item.version} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Knowledge domain names by key, for showing item domains. */
export function domainNameMap(
  domains: readonly { key: string; name: string }[] | undefined,
): Record<string, string> {
  return Object.fromEntries((domains ?? []).map((d) => [d.key, d.name]));
}
