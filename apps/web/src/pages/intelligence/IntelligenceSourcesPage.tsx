import { useState } from 'react';
import {
  Badge,
  Button,
  Caption1,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  Spinner,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableCellLayout,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { ArrowSyncRegular, DismissRegular, EditRegular } from '@fluentui/react-icons';
import type { IntelligenceSource, IntelligenceSyncResult } from '@atlas365/shared-types';
import { errorMessage } from '../../api/errors';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { useNotify } from '../../components/common/notify';
import { Page } from '../../components/common/Page';
import { PageHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { SyncIntervalDialog } from '../../components/intelligence/SyncIntervalDialog';
import {
  CATEGORY_LABELS,
  SOURCE_KIND_LABELS,
  SYNC_STATUS_META,
} from '../../components/intelligence/intelligenceMeta';
import { MetaBadge } from '../../components/knowledge/knowledgeMeta';
import { usePermission } from '../../components/layout/CurrentUserContext';
import {
  useIntelligenceSources,
  useSyncIntelligenceSource,
  useUpdateIntelligenceSource,
} from '../../hooks/useIntelligence';
import { formatDateTime, formatNumber } from '../../lib/format';

const useStyles = makeStyles({
  actions: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'nowrap' },
  bar: { marginBottom: tokens.spacingVerticalM },
  muted: { color: tokens.colorNeutralForeground3 },
  error: {
    color: tokens.colorPaletteRedForeground1,
    display: 'block',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  endpoint: { wordBreak: 'break-all', fontSize: tokens.fontSizeBase200 },
});

function SyncResultBar({
  name,
  result,
  onDismiss,
}: {
  name: string;
  result: IntelligenceSyncResult;
  onDismiss: () => void;
}) {
  const styles = useStyles();
  return (
    <MessageBar intent="success" layout="multiline" className={styles.bar}>
      <MessageBarBody>
        <MessageBarTitle>Sync finished: {name}</MessageBarTitle>
        {formatNumber(result.fetched)} fetched · {formatNumber(result.created)} new ·{' '}
        {formatNumber(result.changed)} changed · {formatNumber(result.unchanged)} unchanged ·{' '}
        {formatNumber(result.removed)} removed · {formatNumber(result.notifications)} notifications
      </MessageBarBody>
      <MessageBarActions
        containerAction={
          <Button
            aria-label="Dismiss"
            appearance="transparent"
            icon={<DismissRegular />}
            onClick={onDismiss}
          />
        }
      />
    </MessageBar>
  );
}

export function IntelligenceSourcesPage() {
  const styles = useStyles();
  const notify = useNotify();
  const canManage = usePermission('intelligence:manage');
  const sources = useIntelligenceSources();
  const update = useUpdateIntelligenceSource();
  const sync = useSyncIntelligenceSource();
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<IntelligenceSource | null>(null);
  const [syncResult, setSyncResult] = useState<{
    name: string;
    result: IntelligenceSyncResult;
  } | null>(null);

  const runSync = (source: IntelligenceSource) => {
    setSyncingId(source.id);
    sync.mutate(source.id, {
      onSuccess: (result) => setSyncResult({ name: source.name, result }),
      onError: (error) => notify('error', `Sync of ${source.name} failed`, errorMessage(error)),
      onSettled: () => setSyncingId(null),
    });
  };

  const toggle = (source: IntelligenceSource, enabled: boolean) => {
    setTogglingId(source.id);
    update.mutate(
      { id: source.id, input: { enabled } },
      {
        onError: (error) =>
          notify('error', `${source.name} could not be updated`, errorMessage(error)),
        onSettled: () => setTogglingId(null),
      },
    );
  };

  return (
    <Page>
      <PageHeader
        title="Intelligence sources"
        description="Official, publicly published feeds that Atlas365 monitors for Microsoft updates, security advisories, deprecations and framework changes."
      />
      <MessageBar intent="info" layout="multiline" className={styles.bar}>
        <MessageBarBody>
          Sources are disabled until an administrator enables them. The first sync of a source
          records a baseline and does not create notifications; later syncs notify about new and
          changed items. Scheduled syncs run in the background worker (which requires Redis), while
          “Sync now” works in every deployment.
        </MessageBarBody>
      </MessageBar>
      {syncResult && (
        <SyncResultBar
          name={syncResult.name}
          result={syncResult.result}
          onDismiss={() => setSyncResult(null)}
        />
      )}
      <Section label="Intelligence sources">
        {sources.isPending && <LoadingState />}
        {sources.isError && (
          <ErrorMessageBar error={sources.error} onRetry={() => void sources.refetch()} />
        )}
        {sources.data?.length === 0 && <Text>No intelligence sources are configured.</Text>}
        {sources.data && sources.data.length > 0 && (
          <Table aria-label="Intelligence sources">
            <TableHeader>
              <TableRow>
                <TableHeaderCell>Source</TableHeaderCell>
                <TableHeaderCell>Type</TableHeaderCell>
                <TableHeaderCell>Enabled</TableHeaderCell>
                <TableHeaderCell>Interval</TableHeaderCell>
                <TableHeaderCell>Last sync</TableHeaderCell>
                <TableHeaderCell>Items</TableHeaderCell>
                <TableHeaderCell>Baseline</TableHeaderCell>
                {canManage && <TableHeaderCell>Actions</TableHeaderCell>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sources.data.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <TableCellLayout description={s.description || undefined}>
                      {s.name}
                      <div className={styles.endpoint}>{s.endpoint}</div>
                    </TableCellLayout>
                  </TableCell>
                  <TableCell>
                    <TableCellLayout description={CATEGORY_LABELS[s.category]}>
                      {SOURCE_KIND_LABELS[s.kind] ?? s.kind}
                    </TableCellLayout>
                  </TableCell>
                  <TableCell>
                    {canManage ? (
                      <Switch
                        checked={s.enabled}
                        disabled={togglingId === s.id}
                        aria-label={`${s.name} enabled`}
                        onChange={(_, d) => toggle(s, d.checked)}
                      />
                    ) : (
                      <Badge appearance="outline" color={s.enabled ? 'success' : 'subtle'}>
                        {s.enabled ? 'Enabled' : 'Disabled'}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    Every {formatNumber(s.syncIntervalHours)}
                    {'\u00a0'}h
                  </TableCell>
                  <TableCell>
                    <MetaBadge meta={SYNC_STATUS_META[s.lastSyncStatus]} />
                    <Caption1 className={styles.muted} block>
                      {formatDateTime(s.lastSyncedAt)}
                    </Caption1>
                    {s.lastError && <Caption1 className={styles.error}>{s.lastError}</Caption1>}
                  </TableCell>
                  <TableCell>{formatNumber(s.itemCount)}</TableCell>
                  <TableCell>
                    {s.baselineCompletedAt ? (
                      formatDateTime(s.baselineCompletedAt)
                    ) : (
                      <Caption1 className={styles.muted}>
                        Not yet — first sync is the baseline
                      </Caption1>
                    )}
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <div className={styles.actions}>
                        <Button
                          size="small"
                          icon={syncingId === s.id ? <Spinner size="tiny" /> : <ArrowSyncRegular />}
                          disabled={syncingId === s.id}
                          onClick={() => runSync(s)}
                        >
                          {syncingId === s.id ? 'Syncing…' : 'Sync now'}
                        </Button>
                        <Tooltip content="Edit sync interval" relationship="label">
                          <Button
                            size="small"
                            icon={<EditRegular />}
                            onClick={() => setEditing(s)}
                          />
                        </Tooltip>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
      {editing && <SyncIntervalDialog source={editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}
