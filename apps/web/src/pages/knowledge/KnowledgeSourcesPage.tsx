import { useState, type ReactNode } from 'react';
import {
  Badge,
  Button,
  Caption1,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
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
  mergeClasses,
} from '@fluentui/react-components';
import {
  AddRegular,
  ArrowSyncRegular,
  DeleteRegular,
  DismissRegular,
  EditRegular,
} from '@fluentui/react-icons';
import type { KnowledgeSource, SyncResult } from '@atlas365/shared-types';
import { AppLink } from '../../components/common/AppLink';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ErrorMessageBar } from '../../components/common/ErrorMessageBar';
import { LoadingState } from '../../components/common/LoadingState';
import { useNotify } from '../../components/common/notify';
import { Page } from '../../components/common/Page';
import { PageHeader, SectionHeader } from '../../components/common/PageHeader';
import { Section } from '../../components/common/Section';
import { KnowledgeSourceDialog } from '../../components/knowledge/KnowledgeSourceDialog';
import {
  ClassificationBadge,
  MetaBadge,
  SOURCE_CATEGORY_LABELS,
  SOURCE_TYPE_LABELS,
  SYNC_STATUS_META,
} from '../../components/knowledge/knowledgeMeta';
import { usePermission } from '../../components/layout/CurrentUserContext';
import {
  useDeleteKnowledgeSource,
  useKnowledgeSources,
  useSyncKnowledgeSource,
} from '../../hooks/useKnowledge';
import { formatDateTime, formatNumber } from '../../lib/format';

const useStyles = makeStyles({
  actions: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'nowrap' },
  badges: { display: 'flex', gap: tokens.spacingHorizontalXS, flexWrap: 'wrap' },
  muted: { color: tokens.colorNeutralForeground3 },
  bar: { marginBottom: tokens.spacingVerticalM },
  caption: { display: 'block', marginBottom: tokens.spacingVerticalS },
});

function SourceStatus({ source }: { source: KnowledgeSource }) {
  const styles = useStyles();
  return (
    <div className={styles.badges}>
      <Badge appearance="outline" color={source.enabled ? 'success' : 'subtle'}>
        {source.enabled ? 'Enabled' : 'Disabled'}
      </Badge>
      {source.type === 'website' && <MetaBadge meta={SYNC_STATUS_META[source.lastSyncStatus]} />}
    </div>
  );
}

function SourcesTable({
  sources,
  label,
  actions,
}: {
  sources: readonly KnowledgeSource[];
  label: string;
  actions?: (source: KnowledgeSource) => ReactNode;
}) {
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHeaderCell>Name</TableHeaderCell>
          <TableHeaderCell>Type</TableHeaderCell>
          <TableHeaderCell>Category</TableHeaderCell>
          <TableHeaderCell>Classification</TableHeaderCell>
          <TableHeaderCell>Readable by</TableHeaderCell>
          <TableHeaderCell>Documents</TableHeaderCell>
          <TableHeaderCell>Last sync</TableHeaderCell>
          <TableHeaderCell>Status</TableHeaderCell>
          {actions && <TableHeaderCell>Actions</TableHeaderCell>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {sources.map((s) => (
          <TableRow key={s.id}>
            <TableCell>
              <TableCellLayout description={s.description || undefined}>
                <AppLink to={`/knowledge/documents?sourceId=${encodeURIComponent(s.id)}`}>
                  {s.name}
                </AppLink>
              </TableCellLayout>
            </TableCell>
            <TableCell>{SOURCE_TYPE_LABELS[s.type]}</TableCell>
            <TableCell>{SOURCE_CATEGORY_LABELS[s.category]}</TableCell>
            <TableCell>
              <ClassificationBadge value={s.classification} />
            </TableCell>
            <TableCell>
              {s.allowedRoles.length > 0 ? s.allowedRoles.join(', ') : 'All readers'}
            </TableCell>
            <TableCell>{formatNumber(s.documentCount)}</TableCell>
            <TableCell>{s.type === 'website' ? formatDateTime(s.lastSyncedAt) : '—'}</TableCell>
            <TableCell>
              <SourceStatus source={s} />
            </TableCell>
            {actions && <TableCell>{actions(s)}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function KnowledgeSourcesPage() {
  const styles = useStyles();
  const notify = useNotify();
  const canManage = usePermission('knowledge:manage');
  const sources = useKnowledgeSources();
  const remove = useDeleteKnowledgeSource();
  const sync = useSyncKnowledgeSource();
  const [editing, setEditing] = useState<{ item: KnowledgeSource | null } | null>(null);
  const [deleting, setDeleting] = useState<KnowledgeSource | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncResult, setSyncResult] = useState<{ name: string; result: SyncResult } | null>(null);

  const own = sources.data?.filter((s) => s.category !== 'compliance-framework') ?? [];
  const framework = sources.data?.filter((s) => s.category === 'compliance-framework') ?? [];

  const runSync = (source: KnowledgeSource) => {
    setSyncingId(source.id);
    sync.mutate(source.id, {
      onSuccess: (result) => setSyncResult({ name: source.name, result }),
      onError: (error) => notify('error', `Sync of ${source.name} failed`, error.message),
      onSettled: () => setSyncingId(null),
    });
  };

  const actions = (s: KnowledgeSource) => (
    <div className={styles.actions}>
      {s.type === 'website' && (
        <Tooltip content="Sync now" relationship="label">
          <Button
            size="small"
            icon={<ArrowSyncRegular />}
            disabled={syncingId === s.id}
            onClick={() => runSync(s)}
          />
        </Tooltip>
      )}
      <Tooltip content="Edit" relationship="label">
        <Button size="small" icon={<EditRegular />} onClick={() => setEditing({ item: s })} />
      </Tooltip>
      <Tooltip content="Delete" relationship="label">
        <Button
          size="small"
          icon={<DeleteRegular />}
          onClick={() => {
            remove.reset();
            setDeleting(s);
          }}
        />
      </Tooltip>
    </div>
  );

  return (
    <Page>
      <PageHeader
        title="Knowledge sources"
        description="Collections of internal documentation and organisation policies the assistant can search. Uploaded documents and approved website pages are indexed for full-text and semantic search."
        actions={
          canManage ? (
            <Button
              appearance="primary"
              icon={<AddRegular />}
              onClick={() => setEditing({ item: null })}
            >
              Add source
            </Button>
          ) : undefined
        }
      />
      {syncResult && (
        <MessageBar
          className={styles.bar}
          intent={syncResult.result.failed > 0 ? 'warning' : 'success'}
          layout="multiline"
        >
          <MessageBarBody>
            <MessageBarTitle>Sync finished: {syncResult.name}</MessageBarTitle>
            {formatNumber(syncResult.result.pages)} pages checked ·{' '}
            {formatNumber(syncResult.result.changed)} new or changed ·{' '}
            {formatNumber(syncResult.result.unchanged)} unchanged ·{' '}
            {formatNumber(syncResult.result.failed)} failed. Changed pages are indexed in the
            background.
          </MessageBarBody>
          <MessageBarActions
            containerAction={
              <Button
                aria-label="Dismiss"
                appearance="transparent"
                icon={<DismissRegular />}
                onClick={() => setSyncResult(null)}
              />
            }
          />
        </MessageBar>
      )}
      {sources.isPending && <LoadingState />}
      {sources.isError && (
        <ErrorMessageBar error={sources.error} onRetry={() => void sources.refetch()} />
      )}
      {sources.data && (
        <Section label="Knowledge sources">
          <SectionHeader title="Internal knowledge and policies" />
          {own.length === 0 ? (
            <Text>
              No knowledge sources are configured.
              {canManage ? ' Add a source to upload documents or index approved web pages.' : ''}
            </Text>
          ) : (
            <SourcesTable
              sources={own}
              label="Knowledge sources"
              actions={canManage ? actions : undefined}
            />
          )}
        </Section>
      )}
      {framework.length > 0 && (
        <Section label="Compliance framework sources">
          <SectionHeader title="Compliance framework content" />
          <Caption1 className={mergeClasses(styles.muted, styles.caption)}>
            These sources hold imported framework content. They are read-only here and are managed
            in the{' '}
            <AppLink to="/compliance/frameworks" inline>
              Compliance Center
            </AppLink>
            .
          </Caption1>
          <SourcesTable sources={framework} label="Compliance framework sources" />
        </Section>
      )}

      {editing && <KnowledgeSourceDialog source={editing.item} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        title="Delete knowledge source?"
        pending={remove.isPending}
        error={remove.error}
        onCancel={() => setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              notify('success', 'Knowledge source deleted', deleting.name);
              setDeleting(null);
            },
          })
        }
      >
        “{deleting?.name}” and all of its {formatNumber(deleting?.documentCount ?? 0)} documents,
        versions and search index entries will be permanently deleted. The assistant can no longer
        use this content.
      </ConfirmDialog>
    </Page>
  );
}
