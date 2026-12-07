import {
  Badge,
  Caption1,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type { IntelligenceItem, IntelligenceSource } from '@atlas365/shared-types';
import { AppLink } from '../../components/common/AppLink';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { Page } from '../../components/common/Page';
import { PageHeader, SectionHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { IntelligenceItemsTable } from '../../components/intelligence/IntelligenceItemsTable';
import { SYNC_STATUS_META } from '../../components/intelligence/intelligenceMeta';
import { MetaBadge } from '../../components/knowledge/knowledgeMeta';
import { useIntelligenceSummary } from '../../hooks/useIntelligence';
import { formatDateTime, formatNumber } from '../../lib/format';

const useStyles = makeStyles({
  cards: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
    gap: tokens.spacingHorizontalL,
    marginBottom: tokens.spacingVerticalL,
  },
  card: {
    backgroundColor: tokens.colorNeutralBackground1,
    borderRadius: tokens.borderRadiusLarge,
    boxShadow: tokens.shadow4,
    padding: tokens.spacingHorizontalL,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
  },
  value: {
    fontSize: tokens.fontSizeHero700,
    fontWeight: tokens.fontWeightSemibold,
    lineHeight: 1.1,
  },
  muted: { color: tokens.colorNeutralForeground3 },
  error: { color: tokens.colorPaletteRedForeground1, display: 'block', wordBreak: 'break-word' },
});

function TotalCard({ label, value, to }: { label: string; value: number; to: string }) {
  const styles = useStyles();
  return (
    <div className={styles.card}>
      <Text className={styles.muted}>{label}</Text>
      <span className={styles.value}>{formatNumber(value)}</span>
      <AppLink to={to}>View all</AppLink>
    </div>
  );
}

function ItemsSection({
  title,
  items,
  empty,
  showSeverity,
}: {
  title: string;
  items: readonly IntelligenceItem[];
  empty: string;
  showSeverity?: boolean;
}) {
  return (
    <Section label={title}>
      <SectionHeader title={title} />
      {items.length === 0 ? (
        <Text>{empty}</Text>
      ) : (
        <IntelligenceItemsTable items={items} label={title} compact showSeverity={showSeverity} />
      )}
    </Section>
  );
}

function SourceHealth({ sources }: { sources: readonly IntelligenceSource[] }) {
  const styles = useStyles();
  return (
    <Section label="Source health">
      <SectionHeader
        title="Source health"
        actions={<AppLink to="/intelligence/sources">Manage sources</AppLink>}
      />
      {sources.length === 0 ? (
        <Text>No intelligence sources are configured.</Text>
      ) : (
        <Table aria-label="Source health" size="small">
          <TableHeader>
            <TableRow>
              <TableHeaderCell>Source</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
              <TableHeaderCell>Last sync</TableHeaderCell>
              <TableHeaderCell>Items</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sources.map((s) => (
              <TableRow key={s.id}>
                <TableCell>{s.name}</TableCell>
                <TableCell>
                  {s.enabled ? (
                    <MetaBadge meta={SYNC_STATUS_META[s.lastSyncStatus]} />
                  ) : (
                    <Badge appearance="outline" color="subtle">
                      Disabled
                    </Badge>
                  )}
                  {s.lastError && s.lastSyncStatus === 'failed' && (
                    <Caption1 className={styles.error}>{s.lastError}</Caption1>
                  )}
                </TableCell>
                <TableCell>
                  <TableCellLayout
                    description={s.baselineCompletedAt ? undefined : 'Baseline not yet completed'}
                  >
                    {formatDateTime(s.lastSyncedAt)}
                  </TableCellLayout>
                </TableCell>
                <TableCell>{formatNumber(s.itemCount)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

export function IntelligenceOverviewPage() {
  const styles = useStyles();
  const summary = useIntelligenceSummary();
  const data = summary.data;
  return (
    <Page>
      <PageHeader
        title="Intelligence Center"
        description="Microsoft updates, security advisories, deprecations and framework changes collected from official published sources."
      />
      {summary.isPending && <LoadingState />}
      {summary.isError && (
        <ErrorMessageBar error={summary.error} onRetry={() => void summary.refetch()} />
      )}
      {data && (
        <>
          <div className={styles.cards} role="group" aria-label="Totals">
            <TotalCard
              label="Microsoft updates"
              value={data.totals.updates}
              to="/intelligence/updates"
            />
            <TotalCard
              label="Security advisories"
              value={data.totals.securityAdvisories}
              to="/intelligence/security-advisories"
            />
            <TotalCard
              label="Deprecations"
              value={data.totals.deprecations}
              to="/intelligence/deprecations"
            />
            <TotalCard
              label="Framework updates"
              value={data.totals.frameworkUpdates}
              to="/intelligence/framework-updates"
            />
          </div>
          <ItemsSection
            title="Changed in the last 14 days"
            items={data.changedLast14Days}
            empty="No items were added or changed in the last 14 days."
          />
          <ItemsSection
            title="Upcoming deprecations and retirements"
            items={data.deprecations}
            empty="No upcoming deprecations or retirements."
          />
          <ItemsSection
            title="Critical security advisories"
            items={data.criticalAdvisories}
            empty="No critical security advisories."
            showSeverity
          />
          <SourceHealth sources={data.sources} />
        </>
      )}
    </Page>
  );
}
