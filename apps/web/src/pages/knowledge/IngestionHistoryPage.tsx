import {
  Badge,
  Caption1,
  Dropdown,
  Field,
  Option,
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
import type { IngestionRun } from '@atlas365/shared-types';
import { AppLink } from '../../components/common/AppLink';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Pager } from '../../components/common/Pager';
import { Section } from '../../components/common/Section';
import {
  MetaBadge,
  RUN_STATUS_META,
  RUN_TRIGGER_LABELS,
  statLabel,
} from '../../components/knowledge/knowledgeMeta';
import { useIngestionRuns, useKnowledgeSources } from '../../hooks/useKnowledge';
import { EMPTY, formatDateTime, formatDuration, formatNumber } from '../../lib/format';
import { useUrlFilters } from '../../lib/searchParams';

const PAGE_SIZE = 50;
const STATUSES = Object.keys(RUN_STATUS_META) as IngestionRun['status'][];

const useStyles = makeStyles({
  filters: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    marginBottom: tokens.spacingVerticalM,
  },
  filter: { minWidth: '200px' },
  stats: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'wrap' },
  muted: { color: tokens.colorNeutralForeground3 },
  error: {
    color: tokens.colorPaletteRedForeground1,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    display: 'block',
  },
});

function duration(run: IngestionRun): string {
  if (!run.finishedAt) return EMPTY;
  const ms = new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
  return Number.isFinite(ms) && ms >= 0 ? formatDuration(ms) : EMPTY;
}

export function IngestionHistoryPage() {
  const styles = useStyles();
  const { values, offset, setFilters, setOffset } = useUrlFilters(['sourceId', 'status'] as const);
  const sources = useKnowledgeSources();
  const runs = useIngestionRuns({
    limit: PAGE_SIZE,
    offset,
    sourceId: values.sourceId || undefined,
    status: (values.status || undefined) as IngestionRun['status'] | undefined,
  });
  const sourceName = sources.data?.find((s) => s.id === values.sourceId)?.name;

  return (
    <Page>
      <PageHeader
        title="Ingestion history"
        description="Background processing of uploads, website syncs, re-indexing and framework imports. Running jobs update automatically."
      />
      <Section label="Ingestion runs">
        <div className={styles.filters}>
          <Field label="Source" className={styles.filter}>
            <Dropdown
              value={values.sourceId ? (sourceName ?? 'Unknown source') : 'All sources'}
              selectedOptions={[values.sourceId]}
              onOptionSelect={(_, d) => setFilters({ sourceId: d.optionValue ?? '' })}
            >
              <Option value="">All sources</Option>
              {(sources.data ?? []).map((s) => (
                <Option key={s.id} value={s.id}>
                  {s.name}
                </Option>
              ))}
            </Dropdown>
          </Field>
          <Field label="Status" className={styles.filter}>
            <Dropdown
              value={
                values.status
                  ? (RUN_STATUS_META[values.status as IngestionRun['status']]?.label ??
                    values.status)
                  : 'All statuses'
              }
              selectedOptions={[values.status]}
              onOptionSelect={(_, d) => setFilters({ status: d.optionValue ?? '' })}
            >
              <Option value="">All statuses</Option>
              {STATUSES.map((s) => (
                <Option key={s} value={s}>
                  {RUN_STATUS_META[s].label}
                </Option>
              ))}
            </Dropdown>
          </Field>
        </div>
        {runs.isPending && <LoadingState />}
        {runs.isError && <ErrorMessageBar error={runs.error} onRetry={() => void runs.refetch()} />}
        {runs.data && runs.data.items.length === 0 && <Text>No ingestion runs found.</Text>}
        {runs.data && runs.data.items.length > 0 && (
          <>
            <Table aria-label="Ingestion runs" size="small">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Started</TableHeaderCell>
                  <TableHeaderCell>Trigger</TableHeaderCell>
                  <TableHeaderCell>Source / document</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell>Statistics</TableHeaderCell>
                  <TableHeaderCell>Duration</TableHeaderCell>
                  <TableHeaderCell>Details</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.data.items.map((run) => {
                  const stats = Object.entries(run.stats);
                  return (
                    <TableRow key={run.id}>
                      <TableCell>{formatDateTime(run.startedAt)}</TableCell>
                      <TableCell>{RUN_TRIGGER_LABELS[run.trigger] ?? run.trigger}</TableCell>
                      <TableCell>
                        <TableCellLayout description={run.sourceName ?? undefined}>
                          {run.documentId ? (
                            <AppLink
                              to={`/knowledge/documents/${encodeURIComponent(run.documentId)}`}
                            >
                              {run.documentTitle ?? 'Document'}
                            </AppLink>
                          ) : (
                            (run.documentTitle ?? EMPTY)
                          )}
                        </TableCellLayout>
                      </TableCell>
                      <TableCell>
                        <MetaBadge meta={RUN_STATUS_META[run.status]} />
                      </TableCell>
                      <TableCell>
                        {stats.length === 0 ? (
                          EMPTY
                        ) : (
                          <div className={styles.stats}>
                            {stats.map(([key, value]) => (
                              <Badge key={key} appearance="outline" color="subtle" size="small">
                                {statLabel(key)}: {formatNumber(value)}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>{duration(run)}</TableCell>
                      <TableCell>
                        {run.detail && <Caption1 className={styles.muted}>{run.detail}</Caption1>}
                        {run.error && <Caption1 className={styles.error}>{run.error}</Caption1>}
                        {!run.detail && !run.error && EMPTY}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <Pager
              offset={offset}
              pageSize={PAGE_SIZE}
              total={runs.data.total}
              onChange={setOffset}
            />
          </>
        )}
      </Section>
    </Page>
  );
}
